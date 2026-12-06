import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Check, Download, Languages, Loader2, Palette, RefreshCw, RotateCcw, Rows3, Settings, SquareRoundCorner } from "lucide-react";
import { checkForUpdate, installUpdate, useUpdater } from "../lib/updater";
import { useStore } from "../store";
import { LANGUAGES, useT } from "../i18n";
import { cx } from "../lib/util";
import { Switch } from "./ui";

export const ACCENTS = [
  { name: "Green", value: "#22c55e" },
  { name: "Emerald", value: "#10b981" },
  { name: "Cyan", value: "#06b6d4" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Violet", value: "#8b5cf6" },
  { name: "Pink", value: "#ec4899" },
  { name: "Orange", value: "#f97316" },
  { name: "Amber", value: "#f59e0b" },
  { name: "Red", value: "#ef4444" },
];

export function Row({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-line px-5 py-5 compact:py-3.5 last:border-b-0">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line-strong text-muted">{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">{title}</div>
        <div className="mt-0.5 text-[13px] text-muted">{hint}</div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-[11px] font-medium tracking-[0.14em] text-muted uppercase">{title}</h2>
      <div className="rounded-xl border border-line bg-panel">{children}</div>
    </section>
  );
}

export function SettingsPage() {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const resetData = useStore((s) => s.resetData);
  const isPreset = ACCENTS.some((a) => a.value === settings.accent);
  const up = useUpdater();
  const busy = up.status === "checking" || up.status === "downloading" || up.status === "installing";
  const updateHint =
    up.status === "checking"
      ? t("updateChecking")
      : up.status === "none"
        ? t("updateNone", { version: up.appVersion })
        : up.status === "available"
          ? t("updateAvailable", { version: up.version ?? "" })
          : up.status === "downloading"
            ? t("updateDownloading", { p: up.progress ?? 0 })
            : up.status === "installing"
              ? t("updateInstalling")
              : up.status === "error"
                ? t("updateError", { msg: up.error ?? "" })
                : t("updateCurrent", { version: up.appVersion || "—" });

  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-9 pt-8 pb-10 compact:pt-5">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Settings size={14} /> ReqLab
        </div>
        <h1 className="mt-3 text-[38px] compact:text-[26px] leading-tight font-bold tracking-[-0.03em]">{t("settings")}</h1>
        <p className="mt-1.5 text-[14px] text-muted">{t("settingsSubtitle")}</p>

        <div className="mt-8 compact:mt-5 space-y-8 compact:space-y-5">
          <Section title={t("appearance")}>
            <Row icon={<Rows3 size={16} />} title={t("compact")} hint={t("compactHint")}>
              <div className="flex items-center gap-3">
                <span className="text-[12.5px] text-muted">{settings.compact ? t("on") : t("off")}</span>
                <Switch checked={settings.compact} onChange={(compact) => setSettings({ compact })} />
              </div>
            </Row>
            <Row icon={<SquareRoundCorner size={16} />} title={t("corners")} hint={t("cornersHint")}>
              <div className="flex items-center gap-3">
                <span className="text-[12.5px] text-muted">{settings.rounded ? t("on") : t("off")}</span>
                <Switch checked={settings.rounded} onChange={(rounded) => setSettings({ rounded })} />
              </div>
            </Row>
            <div className="border-b border-line px-5 py-5 compact:py-3.5 last:border-b-0">
              <div className="flex items-center gap-4">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line-strong text-muted">
                  <Palette size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium">{t("accent")}</div>
                  <div className="mt-0.5 text-[13px] text-muted">{t("accentHint")}</div>
                </div>
                <span className="font-mono text-[12.5px] text-muted uppercase">{settings.accent}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2.5 pl-[52px]">
                {ACCENTS.map((a) => {
                  const active = a.value === settings.accent;
                  return (
                    <button
                      key={a.value}
                      title={a.name}
                      onClick={() => setSettings({ accent: a.value })}
                      className={cx(
                        "flex size-8 items-center justify-center rounded-full border-2 transition-transform hover:scale-110",
                        active ? "border-fg" : "border-transparent",
                      )}
                      style={{ background: a.value }}
                    >
                      {active && <Check size={15} className="text-black/80" strokeWidth={3} />}
                    </button>
                  );
                })}
                <label
                  className={cx(
                    "relative ml-1 flex h-8 cursor-pointer items-center gap-2 rounded-full border px-3 text-[12.5px]",
                    isPreset ? "border-line-strong text-muted hover:text-fg" : "border-accent text-accent-soft",
                  )}
                >
                  <span className="size-3.5 rounded-full border border-white/20" style={{ background: settings.accent }} />
                  {t("custom")}
                  <input
                    type="color"
                    value={settings.accent}
                    onChange={(e) => setSettings({ accent: e.target.value })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>
          </Section>

          <Section title={t("language")}>
            <Row icon={<Languages size={16} />} title={t("language")} hint={t("languageHint")}>
              <div className="flex gap-1.5 rounded-lg border border-line-strong bg-panel-2 p-1">
                {LANGUAGES.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => setSettings({ language: l.id })}
                    className={cx(
                      "rounded-md border px-3 py-1.5 text-[13px] transition-colors",
                      settings.language === l.id
                        ? "border-accent/60 bg-accent/[0.08] font-medium text-fg"
                        : "border-transparent text-muted hover:text-fg",
                    )}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </Row>
          </Section>

          {isTauri() && (
            <Section title={t("updates")}>
              <Row icon={<RefreshCw size={16} />} title={t("autoUpdate")} hint={t("autoUpdateHint")}>
                <div className="flex items-center gap-3">
                  <span className="text-[12.5px] text-muted">{settings.autoUpdate ? t("on") : t("off")}</span>
                  <Switch checked={settings.autoUpdate} onChange={(autoUpdate) => setSettings({ autoUpdate })} />
                </div>
              </Row>
              <Row icon={<Download size={16} />} title={t("updateNow")} hint={updateHint}>
                {up.status === "available" ? (
                  <button className="btn-accent h-9" onClick={installUpdate}>
                    <Download size={14} /> {t("updateInstall")}
                  </button>
                ) : (
                  <button className="btn" disabled={busy} onClick={() => checkForUpdate(false)}>
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {t("updateCheck")}
                  </button>
                )}
              </Row>
            </Section>
          )}

          <Section title={t("data")}>
            <Row icon={<RotateCcw size={16} />} title={t("resetData")} hint={t("resetDataHint")}>
              <button className="btn" onClick={() => confirm(t("resetConfirm")) && resetData()}>
                <RotateCcw size={14} /> {t("reset")}
              </button>
            </Row>
          </Section>
        </div>
      </div>
    </main>
  );
}
