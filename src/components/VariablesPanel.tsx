import { useEffect, useMemo } from "react";
import { AlertTriangle, Braces, Lock, Plus, X } from "lucide-react";
import { useRequest, useStore } from "../store";
import { useT } from "../i18n";
import type { RequestItem } from "../types";
import { cx, kv } from "../lib/util";
import { KeyValueTable } from "./KeyValueTable";

/** Nomes de {{variáveis}} usados em qualquer parte da requisição, na ordem em que aparecem. */
function usedVariables(req: RequestItem) {
  const texts = [
    req.url,
    req.body,
    req.bodyFile,
    req.auth.type === "bearer" ? req.auth.token : "",
    req.auth.type === "basic" ? `${req.auth.username} ${req.auth.password}` : "",
    ...[...req.params, ...req.headers, ...req.form, ...req.multipart].filter((r) => r.enabled).flatMap((r) => [r.key, r.value]),
  ];
  const out: string[] = [];
  for (const text of texts)
    for (const m of text.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

const mask = (v: string) => "•".repeat(Math.min(12, Math.max(6, v.length)));

/** Painel à direita da requisição: ambiente ativo, variáveis usadas nela e todas as variáveis. */
export function VariablesPanel({ requestId, overlay = false }: { requestId: string | null; overlay?: boolean }) {
  const t = useT();
  const req = useRequest(requestId);
  const environments = useStore((s) => s.environments);
  const env = useStore((s) => s.activeEnv());
  const setEnv = useStore((s) => s.setEnv);
  const updateEnv = useStore((s) => s.updateEnv);
  const close = () => useStore.getState().setVariablesOpen(false);
  const secretsStatus = useStore((s) => s.secretsStatus);

  // Sobreposto (tela estreita): Esc fecha, como uma gaveta.
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.key === "Escape" && !(s.activeTabId && s.loading[s.activeTabId])) s.setVariablesOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay]);

  const used = useMemo(() => (req ? usedVariables(req) : []), [req]);
  const lookup = (name: string) => env.variables.find((v) => v.enabled && v.key === name);
  const missing = used.filter((n) => !lookup(n));

  return (
    <aside
      className={cx(
        "flex w-[340px] compact:w-[300px] shrink-0 flex-col overflow-hidden rounded-xl border bg-panel",
        overlay
          ? "absolute top-5 right-6 bottom-5 z-30 border-accent/30 shadow-2xl shadow-black/60 compact:top-3 compact:right-4 compact:bottom-3"
          : "border-line",
      )}
    >
      <div className="flex h-14 compact:h-11 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <Braces size={16} className="text-accent-soft" />
        <h2 className="text-[15px] font-semibold">{t("variables")}</h2>
        <span className="kbd ml-1">Ctrl E</span>
        <button onClick={close} className="ml-auto rounded-md p-1 text-muted hover:bg-white/5 hover:text-fg" title={t("close")}>
          <X size={15} />
        </button>
      </div>

      {/* Ambientes */}
      <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-line px-4 py-3">
        {environments.map((e) => (
          <button
            key={e.id}
            onClick={() => setEnv(e.id)}
            className={cx(
              "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] transition-colors",
              e.id === env.id ? "border-accent/60 bg-accent/[0.08] text-fg" : "border-line-strong text-muted hover:text-fg",
            )}
          >
            <span className={cx("size-1.5 rounded-full", e.id === env.id ? "bg-accent shadow-[0_0_6px] shadow-accent/70" : "bg-line-strong")} />
            {e.name}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Usadas nesta requisição */}
        {req && (
          <section className="border-b border-line px-4 py-3">
            <h3 className="mb-2 text-[11px] font-medium tracking-[0.12em] text-muted uppercase">{t("varsInRequest")}</h3>
            {used.length === 0 ? (
              <p className="text-[12.5px] text-dim">{t("varsNoneUsed")}</p>
            ) : (
              <ul className="space-y-1">
                {used.map((name) => {
                  const v = lookup(name);
                  return (
                    <li key={name} className="flex min-w-0 items-center gap-2 text-[12.5px]">
                      <code
                        className={cx(
                          "shrink-0 rounded-sm px-1 font-mono text-[12px]",
                          v ? "bg-accent/10 text-accent-soft" : "bg-rose-500/10 text-rose-300",
                        )}
                      >
                        {name}
                      </code>
                      {v ? (
                        <span className="flex min-w-0 items-center gap-1 truncate font-mono text-[12px] text-muted" title={v.secret ? undefined : v.value}>
                          {v.secret && <Lock size={11} className="shrink-0 text-dim" />}
                          {v.value ? (v.secret ? mask(v.value) : v.value) : <span className="text-dim italic">{t("varsEmpty")}</span>}
                        </span>
                      ) : (
                        <button
                          onClick={() => updateEnv(env.id, { variables: [...env.variables, kv(name)] })}
                          className="ml-auto flex shrink-0 items-center gap-1 text-[12px] text-rose-300 hover:text-accent-soft"
                        >
                          <Plus size={12} /> {t("varsDefine")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {missing.length > 0 && <p className="mt-2 text-[12px] text-rose-300/90">{t("varsMissing", { n: missing.length, env: env.name })}</p>}
          </section>
        )}

        {/* Todas */}
        <section className="px-4 py-3">
          <h3 className="mb-2 text-[11px] font-medium tracking-[0.12em] text-muted uppercase">{t("varsAll", { env: env.name })}</h3>
          <KeyValueTable
            rows={env.variables}
            onChange={(variables) => updateEnv(env.id, { variables })}
            addLabel={t("addVariable")}
            keyPlaceholder={t("namePh")}
            showDescription={false}
            allowSecret
            dense
          />
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            {t("variablesHintBefore")}{" "}
            <code className="rounded-sm bg-accent/10 px-1 font-mono text-accent-soft">{`{{${t("namePh")}}}`}</code>{" "}
            {t("variablesHintAfter")}
          </p>
          <p className="mt-2 flex items-start gap-2 text-[12px] leading-relaxed text-muted">
            <Lock size={12} className="mt-0.5 shrink-0 text-dim" />
            {t("secretHint")}
          </p>
          {secretsStatus === "unavailable" && (
            <p className="mt-2 flex items-start gap-2 text-[12px] text-amber-400">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              {t("secretUnavailable")}
            </p>
          )}
        </section>
      </div>
    </aside>
  );
}
