import { useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Download, Keyboard, Loader2, SquareTerminal } from "lucide-react";
import { installUpdate, useUpdater } from "../lib/updater";
import { useStore } from "../store";
import { cx } from "../lib/util";
import { Modal } from "./ui";
import { useT, type TKey } from "../i18n";

const SHORTCUTS: [TKey, string][] = [
  ["scSend", "Ctrl Enter"],
  ["scSave", "Ctrl S"],
  ["scSaveAll", "Ctrl Shift S"],
  ["scSearch", "Ctrl K"],
  ["scNew", "Ctrl N"],
  ["scClose", "Ctrl W"],
  ["scCloseAll", "Ctrl Shift W"],
  ["scRename", "F2"],
  ["scNext", "Ctrl Tab"],
  ["scSettings", "Ctrl ,"],
  ["scTerminal", "Ctrl `"],
  ["scSidebar", "Ctrl B"],
  ["scVariables", "Ctrl E"],
];

export function StatusBar() {
  const s = useStore();
  const t = useT();
  const [open, setOpen] = useState(false);
  const up = useUpdater();
  const id = s.activeTabId;
  const loading = id ? s.loading[id] : false;
  const res = id ? s.responses[id] : undefined;
  const dirtyCount = Object.keys(s.drafts).length;
  const state = loading ? "sending" : res?.error ? "error" : "ready";

  return (
    <footer className="flex h-[38px] compact:h-8 shrink-0 items-center gap-2 border-t border-line px-6 text-[12px] text-muted">
      <span
        className={cx(
          "size-1.5 rounded-full",
          state === "ready" && "bg-accent",
          state === "sending" && "animate-pulse bg-amber-400",
          state === "error" && "bg-rose-400",
        )}
      />
      <span className="text-fg/90">{state === "sending" ? t("statusSending") : state === "error" ? t("error") : t("ready")}</span>
      <span className="text-dim">·</span>
      <span>{t("environmentLabel", { name: s.activeEnv().name })}</span>
      {dirtyCount > 0 && (
        <>
          <span className="text-dim">·</span>
          <button onClick={s.saveAll} title={t("saveAllTitle")} className="flex items-center gap-1.5 text-accent-soft hover:underline">
            <span className="size-1.5 rounded-full bg-accent-soft" />
            {t("unsavedCount", { n: dirtyCount })} — {t("saveAll")}
          </button>
        </>
      )}
      {(up.status === "available" || up.status === "downloading" || up.status === "installing") && (
        <>
          <span className="text-dim">·</span>
          <button
            onClick={() => up.status === "available" && installUpdate()}
            disabled={up.status !== "available"}
            title={t("updateInstallTitle")}
            className="flex items-center gap-1.5 text-accent-soft hover:underline disabled:no-underline"
          >
            {up.status === "available" ? <Download size={13} /> : <Loader2 size={13} className="animate-spin" />}
            {up.status === "available"
              ? t("updateAvailable", { version: up.version ?? "" })
              : up.status === "installing"
                ? t("updateInstalling")
                : t("updateDownloading", { p: up.progress ?? 0 })}
          </button>
        </>
      )}
      {isTauri() && (
        <button
          onClick={() => s.setTerminalOpen(!s.terminalOpen)}
          title={`${t("terminal")} (Ctrl+\`)`}
          className={cx("ml-auto flex items-center gap-2 hover:text-fg", s.terminalOpen && "text-accent-soft")}
        >
          <SquareTerminal size={14} /> {t("terminal")}
        </button>
      )}
      <button onClick={() => setOpen(true)} className={cx("flex items-center gap-2 hover:text-fg", isTauri() ? "ml-4" : "ml-auto")}>
        <Keyboard size={14} /> {t("shortcuts")}
      </button>
      {up.appVersion && <span className="ml-3 text-dim">v{up.appVersion}</span>}

      {open && (
        <Modal title={t("shortcutsTitle")} onClose={() => setOpen(false)}>
          <div className="divide-y divide-line">
            {SHORTCUTS.map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between py-2.5 text-[13px]">
                {t(label)}
                <span className="flex gap-1">
                  {keys.split(" ").map((k) => (
                    <span key={k} className="kbd text-[11px]">{k}</span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </footer>
  );
}
