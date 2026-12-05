import { useState } from "react";
import { Check, Info, SquareTerminal, Wand2 } from "lucide-react";
import { useRequest, useStore } from "../store";
import type { AuthType } from "../types";
import { cx, prettyJson } from "../lib/util";
import { toCurl } from "../lib/http";
import { KeyValueTable } from "./KeyValueTable";
import { CodeView } from "./CodeView";
import { StepChip, Tab, useCopy } from "./ui";
import { useT } from "../i18n";

type TabId = "params" | "headers" | "body" | "auth";

export function RequestPanel({ id }: { id: string }) {
  const req = useRequest(id)!;
  const update = useStore((s) => s.updateDraft);
  const vars = useStore((s) => s.activeEnv().variables);
  const t = useT();
  const [tab, setTab] = useState<TabId>("params");
  const { copied, copy } = useCopy();
  const noBody = req.method === "GET" || req.method === "HEAD";

  const field = "h-9 w-full rounded-lg border border-line-strong bg-panel-2 px-3 font-mono text-[13px] outline-none focus:border-accent/60";

  return (
    <section className="card">
      <div className="flex h-16 compact:h-12 shrink-0 items-center gap-3 border-b border-line px-5 compact:px-4">
        <StepChip n="01" />
        <h2 className="text-[17px] compact:text-[15px] font-semibold">{t("request")}</h2>
        <button
          onClick={() => copy(toCurl(req, vars))}
          className="ml-auto flex items-center gap-1.5 text-[12.5px] text-muted hover:text-accent-soft"
        >
          {copied ? <Check size={14} className="text-accent-soft" /> : <SquareTerminal size={14} />}
          {copied ? t("copied") : t("copyCurl")}
        </button>
      </div>

      <div className="flex h-[52px] compact:h-10 shrink-0 items-center gap-1.5 border-b border-line px-5 compact:px-4">
        <Tab active={tab === "params"} onClick={() => setTab("params")} count={req.params.filter((p) => p.enabled).length}>
          {t("params")}
        </Tab>
        <Tab active={tab === "headers"} onClick={() => setTab("headers")} count={req.headers.filter((p) => p.enabled).length}>
          {t("headers")}
        </Tab>
        <Tab active={tab === "body"} onClick={() => setTab("body")}>
          {t("body")}
        </Tab>
        <Tab active={tab === "auth"} onClick={() => setTab("auth")}>
          {t("auth")}
        </Tab>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 compact:p-4">
        {tab === "params" && (
          <>
            <h3 className="text-[15px] compact:text-[14px] font-semibold">{t("queryParams")}</h3>
            <p className="mt-1.5 mb-4 compact:mb-3 text-[13px] text-muted">{t("queryParamsHint")}</p>
            <KeyValueTable rows={req.params} onChange={(params) => update(id, { params })} addLabel={t("addParam")} />
          </>
        )}

        {tab === "headers" && (
          <>
            <h3 className="text-[15px] compact:text-[14px] font-semibold">{t("httpHeaders")}</h3>
            <p className="mt-1.5 mb-4 compact:mb-3 text-[13px] text-muted">
              {t("httpHeadersHintBefore")} <span className="font-mono text-[12px]">Content-Type</span> {t("httpHeadersHintAfter")}
            </p>
            <KeyValueTable rows={req.headers} onChange={(headers) => update(id, { headers })} addLabel={t("addHeader")} />
          </>
        )}

        {tab === "body" &&
          (noBody ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-[13px] text-muted">
              <Info size={20} className="text-dim" />
              {t("noBodyMethod", { method: req.method })}
              <span className="text-dim">{t("noBodyHint")}</span>
            </div>
          ) : (
            <div className="flex h-full min-h-[240px] flex-col overflow-hidden rounded-lg border border-line bg-code">
              <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-3 text-[12px]">
                <span className="rounded-md border border-accent/40 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-soft">JSON</span>
                <button
                  onClick={() => {
                    const p = prettyJson(req.body);
                    if (p) update(id, { body: p });
                  }}
                  className="ml-auto flex items-center gap-1.5 text-muted hover:text-accent-soft"
                >
                  <Wand2 size={13} /> {t("format")}
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <CodeView value={req.body} onChange={(body) => update(id, { body })} placeholder='{ "chave": "valor" }' />
              </div>
            </div>
          ))}

        {tab === "auth" && (
          <div className="max-w-md space-y-4">
            <div>
              <h3 className="text-[15px] font-semibold">{t("auth")}</h3>
              <p className="mt-1.5 text-[13px] text-muted">{t("authHint")}</p>
            </div>
            <div className="flex gap-2">
              {(
                [
                  ["none", t("authNone")],
                  ["bearer", t("authBearer")],
                  ["basic", t("authBasic")],
                ] as [AuthType, string][]
              ).map(([t, label]) => (
                <Tab key={t} active={req.auth.type === t} onClick={() => update(id, { auth: { ...req.auth, type: t } })}>
                  {label}
                </Tab>
              ))}
            </div>
            {req.auth.type === "bearer" && (
              <label className="block text-[12.5px] text-muted">
                {t("token")}
                <input
                  className={cx(field, "mt-1.5 text-fg")}
                  value={req.auth.token}
                  placeholder="{{token}}"
                  onChange={(e) => update(id, { auth: { ...req.auth, token: e.target.value } })}
                />
              </label>
            )}
            {req.auth.type === "basic" && (
              <>
                <label className="block text-[12.5px] text-muted">
                  {t("username")}
                  <input
                    className={cx(field, "mt-1.5 text-fg")}
                    value={req.auth.username}
                    onChange={(e) => update(id, { auth: { ...req.auth, username: e.target.value } })}
                  />
                </label>
                <label className="block text-[12.5px] text-muted">
                  {t("password")}
                  <input
                    type="password"
                    className={cx(field, "mt-1.5 text-fg")}
                    value={req.auth.password}
                    onChange={(e) => update(id, { auth: { ...req.auth, password: e.target.value } })}
                  />
                </label>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex h-11 compact:h-9 shrink-0 items-center gap-2 border-t border-line px-5 compact:px-4 text-[12px] text-muted">
        <Info size={14} className="text-dim" />
        {noBody
          ? t("footerNoBody", { method: req.method })
          : req.body.trim()
            ? t("footerJsonBody")
            : t("footerNoBodyDefined")}
      </div>
    </section>
  );
}
