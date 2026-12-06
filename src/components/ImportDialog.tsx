import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { ImportError, importText, type ImportFormat, type ImportResult } from "../lib/importers";
import { Modal } from "./ui";

const FORMAT_LABEL: Record<ImportFormat, string> = {
  curl: "cURL",
  postman: "Postman",
  insomnia: "Insomnia",
  openapi: "OpenAPI 3",
  swagger: "Swagger 2",
  reqlab: "ReqLab",
};

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const importData = useStore((s) => s.importData);
  const envName = useStore((s) => s.activeEnv().name);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | undefined>();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<{ code: ImportError["code"]; msg: string } | null>(null);
  const [parsing, setParsing] = useState(false);
  const [done, setDone] = useState<ReturnType<typeof importData> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setResult(null);
    setError(null);
    if (!text.trim()) return;
    let stale = false;
    setParsing(true);
    const timer = setTimeout(() => {
      importText(text, fileName)
        .then((r) => !stale && setResult(r))
        .catch((e) => {
          if (stale) return;
          const msg = e instanceof Error ? e.message : String(e);
          setError({ code: e instanceof ImportError ? e.code : "parse", msg });
        })
        .finally(() => !stale && setParsing(false));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text, fileName]);

  const errorText =
    error?.code === "unknown"
      ? t("importErrUnknown")
      : error?.code === "empty"
        ? t("importErrEmpty")
        : error
          ? t("importErrParse", { msg: error.msg })
          : null;

  const requestCount = result?.collections.reduce((n, c) => n + c.requests.length, 0) ?? 0;

  if (done)
    return (
      <Modal title={t("importTitle")} onClose={onClose}>
        <div className="flex items-start gap-3 text-[13.5px]">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-accent-soft" />
          <div>
            <p>{t("importDone", { requests: done.requests, collections: done.collections })}</p>
            {done.variables.length > 0 && (
              <p className="mt-1.5 text-muted">
                {t("importVarsAdded", { env: envName })}{" "}
                <span className="font-mono text-[12px] text-accent-soft">{done.variables.join(", ")}</span>
              </p>
            )}
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <button className="btn-accent h-9" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </Modal>
    );

  return (
    <Modal title={t("importTitle")} onClose={onClose}>
      <p className="mb-3 text-[13px] text-muted">{t("importHint")}</p>
      <textarea
        autoFocus
        spellCheck={false}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setFileName(undefined);
        }}
        placeholder={"curl https://api.example.com/users -H 'Accept: application/json'"}
        className="h-56 w-full resize-none rounded-lg border border-line-strong bg-code p-3 font-mono text-[12.5px] text-fg outline-none placeholder:text-dim focus:border-accent/60"
      />

      <div className="mt-3 flex items-center gap-3">
        <button className="btn" onClick={() => fileInput.current?.click()}>
          <FileUp size={14} /> {fileName ?? t("chooseFile")}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,.yaml,.yml,.txt,.sh"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setText(await file.text());
            setFileName(file.name);
          }}
        />
        <div className="min-w-0 flex-1 text-[12.5px]">
          {parsing ? (
            <span className="flex items-center gap-1.5 text-muted">
              <Loader2 size={13} className="animate-spin" /> {t("importReading")}
            </span>
          ) : error ? (
            <span className="flex items-start gap-1.5 text-amber-400">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span className="break-words">{errorText}</span>
            </span>
          ) : result ? (
            <span className="text-muted">
              <span className="font-medium text-accent-soft">{FORMAT_LABEL[result.format]}</span> ·{" "}
              {t("importSummary", { requests: requestCount, collections: result.collections.length })}
            </span>
          ) : null}
        </div>
      </div>

      {result && (
        <ul className="mt-3 max-h-32 overflow-y-auto rounded-lg border border-line bg-panel-2 px-3 py-2 text-[12.5px] text-muted">
          {result.collections.map((c, i) => (
            <li key={i} className="flex justify-between gap-3 py-0.5">
              <span className="truncate text-fg">{c.name}</span>
              <span className="shrink-0">{c.requests.length}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>
          {t("cancel")}
        </button>
        <button className="btn-accent h-9" disabled={!result || parsing} onClick={() => result && setDone(importData(result))}>
          {t("importButton")}
        </button>
      </div>
    </Modal>
  );
}
