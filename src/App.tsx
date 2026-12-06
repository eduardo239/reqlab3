import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Plus } from "lucide-react";
import { useStore } from "./store";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { RequestHeader } from "./components/RequestHeader";
import { RequestPanel } from "./components/RequestPanel";
import { ResponsePanel } from "./components/ResponsePanel";
import { StatusBar } from "./components/StatusBar";
import { SettingsPage } from "./components/SettingsPage";
import { WorkspacePage } from "./components/WorkspacePage";
import { DocsPage } from "./components/DocsPage";
import { LogoMark } from "./components/ui";
import { useT } from "./i18n";
import { useWorkspaceSync } from "./lib/workspaceSync";
import { useSecretsSync } from "./lib/secrets";
import { useAutoUpdate } from "./lib/updater";
import { SplitPanes } from "./components/SplitPanes";
import { VariablesPanel } from "./components/VariablesPanel";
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
      if (e.ctrlKey && (e.key === "`" || e.code === "Backquote")) {
        e.preventDefault();
        s.setTerminalOpen(!s.terminalOpen);
        return;
      }
      // Dentro do terminal, Ctrl+W/K/N etc. pertencem ao shell.
      if ((e.target as HTMLElement | null)?.closest?.(".xterm")) return;
      if (e.key === "F2" && s.activeTabId && s.view === "requests") {
        e.preventDefault();
        useMenu.getState().setRenaming({ kind: "tab", id: s.activeTabId });
        return;
      }
      if (e.key === "Escape" && s.activeTabId && s.loading[s.activeTabId]) {
        e.preventDefault();
        s.cancel(s.activeTabId);
        return;
      }
      if (!e.ctrlKey && !e.metaKey) return;
      const id = s.activeTabId;
      const key = e.key.toLowerCase();
      const run = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if (key === "enter" && id) run(() => (s.loading[id] ? s.cancel(id) : s.send(id)));
      else if (key === "s" && e.shiftKey) run(() => s.saveAll());
      else if (key === "s" && id) run(() => s.save(id));
      else if (key === "k")
        run(() => {
          // Com a barra recolhida, abre antes de focar a busca.
          if (s.sidebarCollapsed) {
            s.setSidebarCollapsed(false);
            setTimeout(() => searchRef.current?.focus(), 0);
          } else searchRef.current?.focus();
        });
      else if (key === "b") run(() => s.setSidebarCollapsed(!s.sidebarCollapsed));
      else if (key === "e" && !e.shiftKey) run(() => s.setVariablesOpen(!s.variablesOpen));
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

// O xterm só é carregado quando o terminal é aberto pela primeira vez.
const TerminalPanel = lazy(() => import("./components/TerminalPanel").then((m) => ({ default: m.TerminalPanel })));

/** Um erro no terminal não pode derrubar o app inteiro. */
class TerminalBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="shrink-0 border-t border-line bg-code px-6 py-2 font-mono text-[12px] text-rose-400">
        Terminal: {this.state.error}
      </div>
    );
  }
}

function LazyTerminal() {
  const open = useStore((s) => s.terminalOpen);
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);
  if (!isTauri() || !mounted) return null;
  return (
    <TerminalBoundary>
      <Suspense fallback={null}>
        <TerminalPanel />
      </Suspense>
    </TerminalBoundary>
  );
}

/** true quando o elemento é mais estreito que `limit` (acompanha redimensionamentos). */
function useNarrow(ref: React.RefObject<HTMLElement | null>, limit: number) {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < limit));
    ro.observe(el);
    return () => ro.disconnect();
  });
  return narrow;
}

export default function App() {
  const activeId = useStore((s) => s.activeTabId);
  const exists = useStore((s) => (activeId ? s.requests.some((r) => r.id === activeId) : false));
  const newRequest = useStore((s) => s.newRequest);
  const view = useStore((s) => s.view);
  const variablesOpen = useStore((s) => s.variablesOpen);
  // Abaixo de ~1150 px de área útil o painel de variáveis abre por cima, sem espremer requisição/resposta.
  const mainRef = useRef<HTMLElement>(null);
  const narrow = useNarrow(mainRef, 1150);
  const t = useT();
  const searchRef = useRef<HTMLInputElement>(null);
  useShortcuts(searchRef);
  useApplySettings();
  useWorkspaceSync();
  useSecretsSync();
  useAutoUpdate();

  return (
    <div className="flex h-full">
      <Sidebar ref={searchRef} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        {view === "settings" ? (
          <SettingsPage />
        ) : view === "workspace" ? (
          <WorkspacePage />
        ) : view === "docs" ? (
          <DocsPage />
        ) : activeId && exists ? (
          <main
            ref={mainRef}
            className="relative flex min-h-0 flex-1 gap-4 overflow-hidden px-6 pt-5 pb-5 compact:gap-3 compact:px-4 compact:pt-3 compact:pb-3"
          >
            <div key={activeId} className="flex min-w-0 flex-1 flex-col gap-4 compact:gap-3">
              <RequestHeader id={activeId} />
              <SplitPanes left={<RequestPanel id={activeId} />} right={<ResponsePanel id={activeId} />} />
            </div>
            {variablesOpen && <VariablesPanel requestId={activeId} overlay={narrow} />}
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
        <LazyTerminal />
        <StatusBar />
      </div>
      <ContextMenu />
    </div>
  );
}
