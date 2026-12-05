import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { useStore } from "./store";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { RequestHeader } from "./components/RequestHeader";
import { RequestPanel } from "./components/RequestPanel";
import { ResponsePanel } from "./components/ResponsePanel";
import { StatusBar } from "./components/StatusBar";
import { SettingsPage } from "./components/SettingsPage";
import { LogoMark } from "./components/ui";
import { useT } from "./i18n";
import { ContextMenu, useMenu } from "./components/ContextMenu";

/** Aplica as Configurações no <html>: densidade, cor de destaque e idioma. */
function useApplySettings() {
  const { compact, rounded, accent, language } = useStore((s) => s.settings);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = compact ? "compact" : "comfortable";
    root.dataset.corners = rounded ? "rounded" : "square";
    root.style.setProperty("--color-accent", accent);
    root.style.setProperty("--color-accent-soft", `color-mix(in oklab, ${accent} 70%, white)`);
    root.lang = language;
  }, [compact, rounded, accent, language]);
}

function useShortcuts(searchRef: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.key === "F2" && s.activeTabId && s.view === "requests") {
        e.preventDefault();
        useMenu.getState().setRenaming({ kind: "tab", id: s.activeTabId });
        return;
      }
      if (!e.ctrlKey && !e.metaKey) return;
      const id = s.activeTabId;
      const key = e.key.toLowerCase();
      const run = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if (key === "enter" && id) run(() => s.send(id));
      else if (key === "s" && e.shiftKey) run(() => s.saveAll());
      else if (key === "s" && id) run(() => s.save(id));
      else if (key === "k") run(() => searchRef.current?.focus());
      else if (key === ",") run(() => s.setView(s.view === "settings" ? "requests" : "settings"));
      else if (key === "n") run(() => s.newRequest());
      else if (key === "w" && e.shiftKey) run(() => s.closeAll());
      else if (key === "w" && id) run(() => s.closeTab(id));
      else if (key === "tab" && s.openTabs.length > 1)
        run(() => {
          const i = s.openTabs.indexOf(id ?? "");
          const next = (i + (e.shiftKey ? -1 : 1) + s.openTabs.length) % s.openTabs.length;
          s.openRequest(s.openTabs[next]);
        });
    };
    // Desativa o menu nativo do WebView (Recarregar/Inspecionar), exceto em campos de texto.
    const onContext = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest("input, textarea, .cm-editor")) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("contextmenu", onContext);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("contextmenu", onContext);
    };
  }, [searchRef]);
}

export default function App() {
  const activeId = useStore((s) => s.activeTabId);
  const exists = useStore((s) => (activeId ? s.requests.some((r) => r.id === activeId) : false));
  const newRequest = useStore((s) => s.newRequest);
  const view = useStore((s) => s.view);
  const t = useT();
  const searchRef = useRef<HTMLInputElement>(null);
  useShortcuts(searchRef);
  useApplySettings();

  return (
    <div className="flex h-full">
      <Sidebar ref={searchRef} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        {view === "settings" ? (
          <SettingsPage />
        ) : activeId && exists ? (
          <main
            key={activeId}
            className="flex min-h-0 flex-1 flex-col gap-5 overflow-hidden px-9 pt-8 pb-7 compact:gap-3 compact:px-6 compact:pt-5 compact:pb-4"
          >
            <RequestHeader id={activeId} />
            <div className="grid min-h-0 flex-1 grid-cols-2 gap-5 compact:gap-3">
              <RequestPanel id={activeId} />
              <ResponsePanel id={activeId} />
            </div>
          </main>
        ) : (
          <main className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <LogoMark className="size-14 opacity-80" />
            <p className="text-[15px] text-muted">{t("noOpen")}</p>
            <button className="btn border-accent/50 text-accent-soft" onClick={() => newRequest()}>
              <Plus size={15} /> {t("newRequest")}
            </button>
          </main>
        )}
        <StatusBar />
      </div>
      <ContextMenu />
    </div>
  );
}
