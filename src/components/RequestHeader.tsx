import { useRef } from "react";
import { ChevronDown, ChevronRight, Copy, Folder, Loader2, MoreHorizontal, Save, Send, Trash2, Undo2, X } from "lucide-react";
import { parseCurl } from "../lib/importers";
import { useRequest, useStore } from "../store";
import { METHODS, type KV, type RequestItem } from "../types";
import { cx, kv } from "../lib/util";
import { Dropdown, MenuItem, MethodLabel, methodColor } from "./ui";
import { useT } from "../i18n";

/** decodeURIComponent que não lança erro com "%" malformado (ex.: "?q=100%"). */
function safeDecode(s: string) {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

/** Campo de URL que destaca {{variaveis}} — texto real transparente sobre uma camada colorida. */
function UrlInput({ req, vars }: { req: RequestItem; vars: KV[] }) {
  const update = useStore((s) => s.updateDraft);
  const send = useStore((s) => s.send);
  const mirror = useRef<HTMLDivElement>(null);

  const parts = req.url.split(/(\{\{[^}]*\}\})/g);

  const commit = (value: string) => {
    // URL colada com query string → move para a tabela de parâmetros.
    const i = value.indexOf("?");
    if (i === -1) return update(req.id, { url: value });
    const params = [...req.params];
    for (const pair of value.slice(i + 1).split("&").filter(Boolean)) {
      const eq = pair.indexOf("=");
      const k = eq === -1 ? pair : pair.slice(0, eq);
      const v = eq === -1 ? "" : pair.slice(eq + 1);
      params.push(kv(safeDecode(k), safeDecode(v)));
    }
    update(req.id, { url: value.slice(0, i), params });
  };

  const box = "absolute inset-0 px-1 py-0 font-mono text-[14px] leading-9 whitespace-pre";
  return (
    <div className="relative h-9 min-w-0 flex-1 overflow-hidden">
      <div ref={mirror} aria-hidden className={cx(box, "pointer-events-none overflow-hidden")}>
        {parts.map((p, i) => {
          if (!p.startsWith("{{")) return <span key={i} className="text-fg">{p}</span>;
          const name = p.slice(2, -2).trim();
          const known = vars.some((v) => v.enabled && v.key === name);
          return (
            <span
              key={i}
              className={cx(
                "rounded-sm outline outline-1 -outline-offset-1",
                known ? "bg-accent/10 text-accent-soft outline-accent/40" : "bg-rose-500/10 text-rose-300 outline-rose-500/40",
              )}
            >
              {p}
            </span>
          );
        })}
      </div>
      <input
        value={req.url}
        spellCheck={false}
        onChange={(e) => update(req.id, { url: e.target.value })}
        onBlur={(e) => commit(e.target.value)}
        onPaste={(e) => {
          // Colar um comando cURL preenche a requisição inteira (método, URL, cabeçalhos, corpo, auth).
          const text = e.clipboardData.getData("text");
          if (!/^\s*curl[\s^]/i.test(text)) return;
          try {
            const { name: _name, description: _d, ...parsed } = parseCurl(text);
            e.preventDefault();
            update(req.id, parsed);
          } catch {
            /* não deu para interpretar: cola como texto */
          }
        }}
        onScroll={(e) => mirror.current && (mirror.current.scrollLeft = e.currentTarget.scrollLeft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit(e.currentTarget.value);
            send(req.id);
          }
        }}
        placeholder="https://api.exemplo.com/recurso"
        className={cx(box, "w-full bg-transparent text-transparent caret-accent-soft outline-none placeholder:text-dim")}
      />
    </div>
  );
}

export function RequestHeader({ id }: { id: string }) {
  const req = useRequest(id)!;
  const s = useStore();
  const t = useT();
  const collection = s.collections.find((c) => c.id === req.collectionId);
  const dirty = !!s.drafts[id];
  const loading = !!s.loading[id];
  const vars = s.activeEnv().variables;

  return (
    <div className="shrink-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted">
              <Folder size={14} />
              <span className="max-w-48 truncate">{collection?.name}</span>
              <ChevronRight size={12} className="text-dim" />
            </span>
            <input
              value={req.name}
              onChange={(e) => s.updateDraft(id, { name: e.target.value })}
              title={t("rename")}
              className="min-w-0 flex-1 rounded-md bg-transparent px-1 -mx-1 text-[22px] compact:text-[18px] leading-tight font-semibold tracking-[-0.02em] outline-none hover:bg-white/[0.03] focus:bg-white/[0.04]"
            />
            {dirty && <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] text-accent-soft">{t("unsaved")}</span>}
          </div>
          <input
            value={req.description}
            placeholder={t("addDescription")}
            onChange={(e) => s.updateDraft(id, { description: e.target.value })}
            className="mt-0.5 w-full bg-transparent text-[13px] text-muted outline-none placeholder:text-dim"
          />
        </div>
        {dirty && (
          <button className="btn-icon" onClick={() => s.discard(id)} title={t("discard")}>
            <Undo2 size={15} />
          </button>
        )}
        <button
          className={cx("btn", dirty && "border-accent/60 text-accent-soft")}
          onClick={() => s.save(id)}
          title={t("saveTitle")}
        >
          <Save size={15} /> {t("save")}
        </button>
        <Dropdown
          align="right"
          width="w-44"
          trigger={() => (
            <button className="btn-icon">
              <MoreHorizontal size={16} />
            </button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                onClick={() => {
                  s.duplicate(id);
                  close();
                }}
              >
                <Copy size={14} className="text-muted" /> {t("duplicate")}
              </MenuItem>
              <MenuItem
                danger
                onClick={() => {
                  close();
                  if (confirm(t("confirmDelete", { name: req.name }))) s.remove(id);
                }}
              >
                <Trash2 size={14} /> {t("delete")}
              </MenuItem>
            </>
          )}
        </Dropdown>
      </div>

      <div className="mt-3 compact:mt-2 flex h-[54px] compact:h-12 items-center gap-3 rounded-xl border border-line bg-panel pr-2.5 pl-2.5 focus-within:border-accent/50">
        <Dropdown
          width="w-36"
          trigger={(open) => (
            <button
              className={cx(
                "flex h-10 compact:h-8 w-[82px] items-center justify-between rounded-lg border bg-panel-2 px-3 font-mono text-[14px] font-semibold",
                open ? "border-accent/60" : "border-line-strong",
                methodColor[req.method],
              )}
            >
              {req.method === "DELETE" ? "DEL" : req.method === "OPTIONS" ? "OPT" : req.method}
              <ChevronDown size={14} className="text-muted" />
            </button>
          )}
        >
          {(close) =>
            METHODS.map((m) => (
              <MenuItem
                key={m}
                onClick={() => {
                  s.updateDraft(id, { method: m });
                  close();
                }}
              >
                <MethodLabel method={m} className="text-[12px]" />
              </MenuItem>
            ))
          }
        </Dropdown>

        <UrlInput req={req} vars={vars} />

        <button
          className="group btn-accent h-10 compact:h-8"
          onClick={() => (loading ? s.cancel(id) : s.send(id))}
          title={loading ? t("cancelTitle") : t("sendTitle")}
        >
          {loading ? (
            <>
              <Loader2 size={16} className="animate-spin group-hover:hidden" />
              <X size={16} className="hidden group-hover:block" />
              {t("cancel")}
            </>
          ) : (
            <>
              <Send size={16} />
              {t("send")}
            </>
          )}
          <span className="rounded-sm border border-accent/40 px-1.5 py-px font-mono text-[10px] text-accent-soft/80">
            {loading ? "Esc" : "Ctrl ↵"}
          </span>
        </button>
      </div>
    </div>
  );
}
