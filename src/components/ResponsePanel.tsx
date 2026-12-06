import { useMemo, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, ChevronDown, Code2, Copy, Download, Loader2, Send, XCircle } from "lucide-react";
import { useStore } from "../store";
import { cx, formatBytes, prettyJson } from "../lib/util";
import { CodeView } from "./CodeView";
import { Dropdown, MenuItem, StepChip, Tab, useCopy } from "./ui";
import { useT } from "../i18n";

type View = "pretty" | "raw";

const REASONS: Record<number, string> = {
  200: "OK", 201: "Created", 202: "Accepted", 204: "No Content", 301: "Moved", 302: "Found", 304: "Not Modified",
  400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 409: "Conflict", 422: "Unprocessable",
  429: "Too Many Requests", 500: "Server Error", 502: "Bad Gateway", 503: "Unavailable", 504: "Timeout",
};

function StatusBadge({ status, text }: { status: number; text: string }) {
  const ok = status < 300;
  const warn = status >= 300 && status < 500;
  const Icon = ok ? CheckCircle2 : warn ? AlertTriangle : XCircle;
  return (
    <span
      className={cx(
        "flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[12px] font-semibold",
        ok && "border-emerald-500/50 bg-emerald-500/10 text-emerald-400",
        warn && "border-amber-500/50 bg-amber-500/10 text-amber-400",
        !ok && !warn && "border-rose-500/50 bg-rose-500/10 text-rose-400",
      )}
    >
      <Icon size={13} /> {status} {text || REASONS[status] || ""}
    </span>
  );
}

export function ResponsePanel({ id }: { id: string }) {
  const res = useStore((s) => s.responses[id]);
  const loading = useStore((s) => !!s.loading[id]);
  const cancel = useStore((s) => s.cancel);
  const t = useT();
  const [tab, setTab] = useState<"body" | "headers">("body");
  const [view, setView] = useState<View>("pretty");
  const { copied, copy } = useCopy();

  const contentType = res?.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
  const [mime, ...rest] = contentType.split(";").map((x) => x.trim());
  const charset = rest.find((p) => p.toLowerCase().startsWith("charset="))?.split("=")[1]?.toUpperCase();

  const pretty = useMemo(() => (res ? prettyJson(res.body) : null), [res]);
  const isJson = pretty !== null;
  const shown = res ? (view === "pretty" && isJson ? pretty : res.body) : "";

  const download = () => {
    const blob = new Blob([shown], { type: mime || "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = isJson ? "response.json" : "response.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section className="card">
      <div className="flex h-16 compact:h-12 shrink-0 items-center gap-3 border-b border-line px-5 compact:px-4">
        <StepChip n="02" />
        <h2 className="text-[17px] compact:text-[15px] font-semibold">{t("response")}</h2>
        {res && !res.error && (
          <div className="ml-auto flex items-center gap-3 text-[12.5px] text-muted">
            <StatusBadge status={res.status} text={res.statusText} />
            <span>{res.timeMs} ms</span>
            <span>{formatBytes(res.size)}</span>
          </div>
        )}
      </div>

      <div className="flex h-[52px] compact:h-10 shrink-0 items-center gap-1.5 border-b border-line px-5 compact:px-4">
        <Tab active={tab === "body"} onClick={() => setTab("body")}>
          {t("body")}
        </Tab>
        <Tab active={tab === "headers"} onClick={() => setTab("headers")} count={res?.headers.length}>
          {t("headers")}
        </Tab>
        {res && !res.error && (
          <button onClick={() => copy(shown)} className="ml-auto flex items-center gap-1.5 text-[12.5px] text-muted hover:text-accent-soft">
            {copied ? <Check size={14} className="text-accent-soft" /> : <Copy size={14} />}
            {copied ? t("copied") : t("copy")}
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-hidden p-5 compact:p-4">
        {loading && !res ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px] text-muted">
            <Loader2 size={16} className="animate-spin text-accent-soft" /> {t("sendingRequest")}
            <button className="btn ml-2 h-7 px-2.5 text-[12px]" onClick={() => cancel(id)}>
              {t("cancel")}
            </button>
          </div>
        ) : !res ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <div className="flex size-12 items-center justify-center rounded-xl border border-accent/30 bg-accent/[0.05]">
              <Send size={20} className="text-accent-soft" />
            </div>
            <p className="text-[14px] font-medium">{t("noResponse")}</p>
            <p className="text-[13px] text-muted">
              {t("noResponseClick")} <span className="text-accent-soft">{t("send")}</span> {t("noResponsePress")}{" "}
              <span className="kbd">Ctrl ↵</span>
            </p>
          </div>
        ) : res.error ? (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/[0.06] p-4 text-[13px]">
            <div className="mb-1.5 flex items-center gap-2 font-semibold text-rose-400">
              <XCircle size={15} /> {t("requestFailed")}
            </div>
            <p className="font-mono text-[12.5px] break-all text-rose-200/80">{res.error}</p>
          </div>
        ) : tab === "body" ? (
          <div className={cx("flex h-full flex-col overflow-hidden rounded-xl border border-accent/25 bg-code", loading && "opacity-60")}>
            <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-3 text-[12px]">
              <Dropdown
                width="w-36"
                trigger={() => (
                  <button className="flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent/[0.06] px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-soft">
                    {isJson ? "JSON" : t("text")} <ChevronDown size={12} />
                  </button>
                )}
              >
                {(close) => (
                  <>
                    <MenuItem onClick={() => { setView("pretty"); close(); }}>{t("formatted")}</MenuItem>
                    <MenuItem onClick={() => { setView("raw"); close(); }}>{t("raw")}</MenuItem>
                  </>
                )}
              </Dropdown>
              <span className="text-fg/80">{view === "pretty" && isJson ? t("formatted") : t("raw")}</span>
              <button onClick={download} className="ml-auto text-muted hover:text-accent-soft" title={t("download")}>
                <Download size={15} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <CodeView value={shown} readOnly language={isJson ? "json" : "text"} />
            </div>
          </div>
        ) : (
          <div className="h-full overflow-auto rounded-lg border border-line">
            {res.headers.map(([k, v], i) => (
              <div key={i} className="grid grid-cols-[minmax(140px,0.8fr)_1.4fr] gap-3 border-b border-line px-4 py-2.5 compact:py-1.5 last:border-b-0">
                <span className="font-mono text-[12.5px] text-muted">{k}</span>
                <span className="font-mono text-[12.5px] break-all text-fg/90 select-text">{v}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex h-11 compact:h-9 shrink-0 items-center gap-2 border-t border-line px-5 compact:px-4 font-mono text-[12px] text-muted">
        <Code2 size={14} className="text-dim" />
        {mime || "—"}
        <span className="ml-auto font-sans">{charset ?? (res ? "UTF-8" : "")}</span>
      </div>
    </section>
  );
}
