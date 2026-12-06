import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useStore } from "../store";
import { useT } from "../i18n";
import type { RequestItem } from "../types";
import { CODE_LANGS, generateCode, type CodeLang } from "../lib/codegen";
import { CodeView } from "./CodeView";
import { Modal, Switch, Tab, useCopy } from "./ui";

const SHORT: Record<CodeLang, string> = { curl: "cURL", fetch: "fetch", axios: "axios", python: "Python", go: "Go", csharp: "C#" };

export function CodeDialog({ req, onClose }: { req: RequestItem; onClose: () => void }) {
  const t = useT();
  const vars = useStore((s) => s.activeEnv().variables);
  const lang = useStore((s) => s.settings.codeLang);
  const setSettings = useStore((s) => s.setSettings);
  const [resolve, setResolve] = useState(true);
  const { copied, copy } = useCopy();
  const code = useMemo(() => generateCode(lang, req, vars, resolve), [lang, req, vars, resolve]);
  const info = CODE_LANGS.find((l) => l.id === lang)!;

  return (
    <Modal title={t("codeTitle")} onClose={onClose} width="w-[820px]">
      <div className="flex flex-wrap items-center gap-1.5">
        {CODE_LANGS.map((l) => (
          <Tab key={l.id} active={l.id === lang} onClick={() => setSettings({ codeLang: l.id })}>
            {SHORT[l.id]}
          </Tab>
        ))}
      </div>

      <div className="mt-3 flex h-[min(52vh,460px)] flex-col overflow-hidden rounded-lg border border-line bg-code">
        <div className="flex h-10 shrink-0 items-center gap-3 border-b border-line px-3 text-[12px]">
          <span className="font-mono text-[11.5px] text-muted">{info.label}</span>
          <button onClick={() => copy(code)} className="ml-auto flex items-center gap-1.5 text-muted hover:text-accent-soft">
            {copied ? <Check size={13} className="text-accent-soft" /> : <Copy size={13} />}
            {copied ? t("copied") : t("copy")}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <CodeView value={code} readOnly language="text" />
        </div>
      </div>

      <label className="mt-4 flex items-start gap-3 text-[13px]">
        <Switch checked={resolve} onChange={setResolve} />
        <span>
          {t("codeResolve")}
          <span className="mt-0.5 block text-[12px] text-muted">{resolve ? t("codeResolveOnHint") : t("codeResolveOffHint")}</span>
        </span>
      </label>
    </Modal>
  );
}
