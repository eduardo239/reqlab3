import { useMemo, useRef, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { BookOpen, Check, CircleAlert, FileText, Folder, FolderOpen, LoaderCircle, Pencil } from "lucide-react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { cx } from "../lib/util";
import { authLabel, buildDocModel, docText, renderDocFiles, type DocRequest, type DocText } from "../lib/docs";
import type { KV } from "../types";
import { MethodLabel, methodColor } from "./ui";

function H({ children }: { children: ReactNode }) {
  return <h4 className="mt-5 mb-2 text-[11px] font-medium tracking-[0.14em] text-muted uppercase">{children}</h4>;
}

function KVTable({ rows, T }: { rows: KV[]; T: DocText }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <table className="w-full text-[13px]">
        <thead className="bg-panel-2 text-left text-[12px] text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">{T.key}</th>
            <th className="px-3 py-2 font-medium">{T.value}</th>
            <th className="px-3 py-2 font-medium">{T.description}</th>
            <th className="w-16 px-3 py-2 font-medium">{T.active}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={cx("border-t border-line align-top", !r.enabled && "opacity-50")}>
              <td className="px-3 py-2 font-mono text-[12px] break-all text-accent-soft">{r.key || "—"}</td>
              <td className="px-3 py-2 font-mono text-[12px] break-all text-accent-soft">{r.value || "—"}</td>
              <td className="px-3 py-2 text-muted">{r.description || "—"}</td>
              <td className="px-3 py-2 text-muted">{r.enabled ? T.yes : T.no}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const pre = "overflow-x-auto rounded-lg border border-line bg-code px-4 py-3 font-mono text-[12.5px] leading-relaxed select-text";

function RequestDoc({ r, collection, T, onEdit }: { r: DocRequest; collection: string; T: DocText; onEdit: () => void }) {
  const t = useT();
  return (
    <article id={`doc-${r.anchor}`} className="scroll-mt-4 rounded-xl border border-line bg-panel px-6 py-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-dim">{collection}</div>
          <h3 className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em]">{r.name}</h3>
        </div>
        <button className="btn h-8" onClick={onEdit} title={t("docsEdit")}>
          <Pencil size={13} /> {t("docsEdit")}
        </button>
      </div>
      <p className={cx("mt-1.5 text-[14px] whitespace-pre-wrap select-text", r.description ? "text-muted" : "text-dim italic")}>
        {r.description || t("docsNoDescriptionHint")}
      </p>
      <div className="mt-4 flex items-center gap-3 overflow-x-auto rounded-lg border border-line-strong bg-code px-4 py-2.5">
        <span className={cx("font-mono text-[12px] font-semibold", methodColor[r.method])}>{r.method}</span>
        <code className="font-mono text-[12.5px] whitespace-nowrap select-text">{r.url}</code>
      </div>
      {r.params.length > 0 && (
        <>
          <H>{T.params}</H>
          <KVTable rows={r.params} T={T} />
        </>
      )}
      {r.headers.length > 0 && (
        <>
          <H>{T.headers}</H>
          <KVTable rows={r.headers} T={T} />
        </>
      )}
      <H>{T.auth}</H>
      <span className="rounded-md border border-accent/40 bg-accent/[0.06] px-2.5 py-1 text-[12px] text-accent-soft">
        {authLabel(r.auth, T)}
      </span>
      {r.auth.type === "bearer" && (
        <div className="mt-2 text-[13px] text-muted">
          {T.token}: <code className="font-mono text-accent-soft">{r.auth.token || T.hidden}</code>
        </div>
      )}
      {r.auth.type === "basic" && (
        <div className="mt-2 space-y-0.5 text-[13px] text-muted">
          <div>
            {T.username}: <code className="font-mono text-accent-soft">{r.auth.username || "—"}</code>
          </div>
          <div>
            {T.password}: <code className="font-mono text-accent-soft">{r.auth.password || T.hidden}</code>
          </div>
        </div>
      )}
      {r.body && (
        <>
          <H>{T.body}</H>
          <pre className={pre}>{r.body}</pre>
        </>
      )}
      <H>{T.example}</H>
      <pre className={pre}>{r.curl}</pre>
    </article>
  );
}

export function DocsPage() {
  const t = useT();
  const lang = useStore((s) => s.settings.language);
  const accent = useStore((s) => s.settings.accent);
  const ws = useStore((s) => s.activeWorkspace());
  const collections = useStore((s) => s.collections);
  const requests = useStore((s) => s.requests);
  const environments = useStore((s) => s.environments);
  const openRequest = useStore((s) => s.openRequest);
  const setView = useStore((s) => s.setView);
  const T = docText(lang);
  const scroller = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [active, setActive] = useState<string | null>(null);

  const model = useMemo(
    () => buildDocModel(ws.name, collections, requests, environments, ws.id),
    [ws.name, ws.id, collections, requests, environments],
  );
  const path = ws.path.trim();
  const desktop = isTauri();

  const go = (anchor: string) => {
    setActive(anchor);
    document.getElementById(`doc-${anchor}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const generate = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const fresh = buildDocModel(ws.name, collections, requests, environments, ws.id);
      const dir = await invoke<string>("docs_write", { path, files: renderDocFiles(fresh, lang, accent) });
      setMsg({ ok: true, text: t("docsGenerated", { path: dir }) });
    } catch (e) {
      const raw = String(e);
      setMsg({ ok: false, text: raw === "folder_missing" ? t("gitFolderMissing") : raw });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-9 pt-8 pb-10 compact:pt-5">
      <div className="mx-auto flex max-w-6xl gap-8">
        {/* Índice */}
        <nav className="sticky top-0 hidden max-h-[calc(100vh-12rem)] w-56 shrink-0 self-start overflow-y-auto pt-1 lg:block">
          <div className="mb-2 text-[11px] font-medium tracking-[0.14em] text-muted uppercase">{T.collections}</div>
          {model.collections.map((c) => (
            <div key={c.id} className="mb-2">
              <button onClick={() => go(c.anchor)} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] font-medium hover:bg-white/[0.03]">
                <Folder size={14} className="shrink-0 text-muted" />
                <span className="truncate">{c.name}</span>
              </button>
              {c.requests.map((r) => (
                <button
                  key={r.id}
                  onClick={() => go(r.anchor)}
                  className={cx(
                    "flex w-full items-center gap-2.5 rounded-md border py-1 pr-2 pl-6 text-left text-[12.5px]",
                    active === r.anchor ? "border-accent/60 bg-accent/[0.06] text-fg" : "border-transparent text-muted hover:text-fg",
                  )}
                >
                  <MethodLabel method={r.method} className="w-8 shrink-0" />
                  <span className="truncate">{r.name}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        {/* Conteúdo */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[13px] text-muted">
            <BookOpen size={14} /> {T.title}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-4">
            <h1 className="min-w-0 flex-1 text-[38px] compact:text-[26px] leading-tight font-bold tracking-[-0.03em]">{ws.name}</h1>
            {desktop && (
              <button
                className="btn border-accent/50 text-accent-soft"
                disabled={!path || busy}
                onClick={generate}
                title={path ? `${path}/doc` : t("docsNeedFolder")}
              >
                {busy ? <LoaderCircle size={15} className="animate-spin" /> : <FileText size={15} />}
                {t("docsGenerate")}
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[14px] text-muted">{t("docsSubtitle")}</p>

          {desktop && !path && (
            <button onClick={() => setView("workspace")} className="mt-3 flex items-center gap-2 text-[13px] text-amber-400 hover:underline">
              <FolderOpen size={14} /> {t("docsNeedFolder")}
            </button>
          )}
          {msg && (
            <div className={cx("mt-3 flex items-start gap-2 text-[13px]", msg.ok ? "text-accent-soft" : "text-rose-400")}>
              {msg.ok ? <Check size={15} className="mt-0.5 shrink-0" /> : <CircleAlert size={15} className="mt-0.5 shrink-0" />}
              <span className="font-mono text-[12px] break-all select-text">{msg.text}</span>
            </div>
          )}

          <div className="mt-6 flex gap-3">
            {[
              [model.collections.length, T.collections],
              [model.requestCount, T.requests],
              [model.variables.length, T.variables],
            ].map(([n, label]) => (
              <div key={label} className="rounded-xl border border-line bg-panel px-4 py-3">
                <div className="text-[22px] font-semibold">{n}</div>
                <div className="text-[12px] text-muted">{label}</div>
              </div>
            ))}
          </div>

          {model.collections.length === 0 && <p className="mt-10 text-[14px] text-dim">{T.empty}</p>}

          {model.collections.map((c) => (
            <section key={c.id} id={`doc-${c.anchor}`} className="scroll-mt-4">
              <h2 className="mt-10 mb-3 flex items-center gap-2.5 text-[12px] font-medium tracking-[0.14em] text-muted uppercase">
                <FolderOpen size={15} /> {c.name}
                <span className="tracking-normal text-accent-soft">{c.requests.length}</span>
              </h2>
              <div className="space-y-4">
                {c.requests.length === 0 && <p className="text-[13px] text-dim">{T.noRequests}</p>}
                {c.requests.map((r) => (
                  <RequestDoc key={r.id} r={r} collection={c.name} T={T} onEdit={() => openRequest(r.id)} />
                ))}
              </div>
            </section>
          ))}

          {model.variables.length > 0 && (
            <section>
              <h2 className="mt-10 mb-3 text-[12px] font-medium tracking-[0.14em] text-muted uppercase">{T.variables}</h2>
              <div className="overflow-hidden rounded-xl border border-line bg-panel">
                <table className="w-full text-[13px]">
                  <thead className="bg-panel-2 text-left text-[12px] text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">{T.variable}</th>
                      <th className="px-4 py-2 font-medium">{T.description}</th>
                      {environments.map((e) => (
                        <th key={e.id} className="px-4 py-2 font-medium">
                          {e.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {model.variables.map((v) => (
                      <tr key={v.name} className="border-t border-line align-top">
                        <td className="px-4 py-2 font-mono text-[12px] text-accent-soft">{`{{${v.name}}}`}</td>
                        <td className="px-4 py-2 text-muted">{v.description || "—"}</td>
                        {environments.map((e) => {
                          const x = v.values.find((y) => y.env === e.name);
                          return (
                            <td key={e.id} className="px-4 py-2 font-mono text-[12px] break-all">
                              {!x ? (
                                <span className="text-dim">{T.notSet}</span>
                              ) : x.value === null ? (
                                <span className="text-dim italic">{T.secret}</span>
                              ) : (
                                x.value
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
