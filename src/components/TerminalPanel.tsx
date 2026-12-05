import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { ChevronDown, GitBranch, Plus, SquareTerminal, Trash2, X } from "lucide-react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { cx } from "../lib/util";
import { terminal, type ShellInfo } from "../lib/native";
import { Dropdown, MenuItem } from "./ui";
import { TerminalGitBar, type CommandBuilder } from "./TerminalGitBar";

interface TermTab {
  key: number;
  shell: ShellInfo;
  cwd: string;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

type Sender = (data: string) => void;

function TerminalView({
  tab,
  active,
  onExit,
  onReady,
}: {
  tab: TermTab;
  active: boolean;
  onExit: () => void;
  /** Avisa o painel quando o shell está pronto para receber comandos (e quando deixa de estar). */
  onReady: (key: number, send: Sender | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    const host = hostRef.current!;
    const term = new Terminal({
      fontFamily: css("--font-mono") || "monospace",
      fontSize: 13,
      cursorBlink: true,
      allowProposedApi: false,
      scrollback: 5000,
      theme: {
        background: css("--color-code"),
        foreground: css("--color-fg"),
        cursor: css("--color-accent-soft"),
        cursorAccent: css("--color-code"),
        selectionBackground: "rgba(255,255,255,0.18)",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    termRef.current = term;
    fitRef.current = fit;

    // Copiar/colar: Ctrl+Shift+C / Ctrl+Shift+V (Ctrl+C sem seleção continua sendo SIGINT).
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === "`") return false; // deixa o atalho do app alternar o painel
      if (e.ctrlKey && k === "c" && term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection()).catch(() => {});
        return false;
      }
      if (e.ctrlKey && e.shiftKey && k === "v") {
        navigator.clipboard.readText().then((t) => term.paste(t), () => {});
        return false;
      }
      return true;
    });

    const safeFit = () => {
      if (host.offsetWidth > 0 && host.offsetHeight > 0) fit.fit();
    };
    safeFit();

    let id: number | null = null;
    let disposed = false;
    terminal
      .spawn(tab.shell.id, tab.cwd, term.cols, term.rows, (ev) => {
        if (ev.type === "data") term.write(ev.data);
        else if (!disposed) onExitRef.current();
      })
      .then((pid) => {
        if (disposed) return void terminal.kill(pid);
        id = pid;
        onReadyRef.current(tab.key, (d) => terminal.write(pid, d).catch(() => {}));
      })
      .catch((err) => term.write(`\x1b[31m${String(err)}\x1b[0m\r\n`));

    const dataSub = term.onData((d) => id !== null && terminal.write(id, d).catch(() => {}));
    const resizeSub = term.onResize(({ cols, rows }) => id !== null && terminal.resize(id, cols, rows).catch(() => {}));
    const ro = new ResizeObserver(safeFit);
    ro.observe(host);
    document.fonts?.ready.then(() => !disposed && safeFit());

    return () => {
      disposed = true;
      onReadyRef.current(tab.key, null);
      ro.disconnect();
      dataSub.dispose();
      resizeSub.dispose();
      if (id !== null) terminal.kill(id);
      term.dispose();
    };
  }, [tab.key]);

  useEffect(() => {
    if (!active) return;
    requestAnimationFrame(() => {
      const host = hostRef.current;
      if (host && host.offsetWidth > 0) fitRef.current?.fit();
      termRef.current?.focus();
    });
  }, [active]);

  return <div ref={hostRef} className={cx("absolute inset-0 py-1.5 pl-3", !active && "invisible")} />;
}

export function TerminalPanel() {
  const t = useT();
  const open = useStore((s) => s.terminalOpen);
  const setOpen = useStore((s) => s.setTerminalOpen);
  const preferred = useStore((s) => s.terminalShell);
  const setPreferred = useStore((s) => s.setTerminalShell);
  const nonce = useStore((s) => s.terminalNonce);
  const [shells, setShells] = useState<ShellInfo[] | null>(null);
  const [tabs, setTabs] = useState<TermTab[]>([]);
  const [activeKey, setActiveKey] = useState<number | null>(null);
  const [height, setHeight] = useState(280);
  const [gitBar, setGitBar] = useState(true);
  const senders = useRef(new Map<number, Sender>());
  const queued = useRef(new Map<number, string[]>());
  const nextKey = useRef(1);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  useEffect(() => {
    terminal.shells().then(setShells, () => setShells([]));
  }, []);

  const makeTab = (shellId?: string): TermTab | null => {
    if (!shells?.length) return null;
    const shell =
      shells.find((s) => s.id === (shellId ?? preferred)) ?? shells.find((s) => s.isDefault) ?? shells[0];
    const cwd = useStore.getState().activeWorkspace()?.path ?? "";
    return { key: nextKey.current++, shell, cwd };
  };

  const add = (shellId?: string) => {
    const tab = makeTab(shellId);
    if (!tab) return null;
    if (shellId) setPreferred(shellId);
    tabsRef.current = [...tabsRef.current, tab];
    setTabs(tabsRef.current);
    setActiveKey(tab.key);
    return tab;
  };

  const onReady = (key: number, send: Sender | null) => {
    if (!send) return void senders.current.delete(key);
    senders.current.set(key, send);
    for (const line of queued.current.get(key) ?? []) send(line);
    queued.current.delete(key);
  };

  /** Digita um comando no terminal ativo e tecla Enter (abre um terminal se não houver). */
  const exec = (build: CommandBuilder) => {
    const tab = tabsRef.current.find((x) => x.key === activeKey) ?? tabsRef.current[0] ?? add();
    if (!tab) return;
    setActiveKey(tab.key);
    setOpen(true);
    const line = build(tab.shell.id) + "\r";
    const send = senders.current.get(tab.key);
    if (send) send(line);
    else queued.current.set(tab.key, [...(queued.current.get(tab.key) ?? []), line]);
  };

  const close = (key: number) => {
    const prev = tabsRef.current;
    const idx = prev.findIndex((x) => x.key === key);
    if (idx < 0) return;
    const rest = prev.filter((x) => x.key !== key);
    tabsRef.current = rest;
    setTabs(rest);
    if (rest.length === 0) setOpen(false);
    setActiveKey((cur) => (cur === key ? (rest[Math.min(idx, rest.length - 1)]?.key ?? null) : cur));
  };

  // Ao abrir o painel vazio, cria um terminal com o shell preferido.
  useEffect(() => {
    if (!open || !shells?.length) return;
    setTabs((prev) => {
      if (prev.length) return prev;
      const tab = makeTab();
      if (!tab) return prev;
      setActiveKey(tab.key);
      return [tab];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, shells]);

  // "Abrir terminal aqui" (página do workspace) com o painel já em uso: nova aba.
  useEffect(() => {
    if (nonce > 0 && tabsRef.current.length > 0) add();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: MouseEvent) =>
      setHeight(Math.min(Math.max(startH + startY - ev.clientY, 120), window.innerHeight - 220));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  if (!isTauri()) return null;

  return (
    <section style={{ height }} className={cx("relative flex shrink-0 flex-col border-t border-line bg-code", !open && "hidden")}>
      <div onMouseDown={startResize} className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize" />
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-3 text-[12px]">
        <SquareTerminal size={14} className="mr-1 text-muted" />
        <div className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => (
            <div
              key={tab.key}
              onClick={() => setActiveKey(tab.key)}
              onAuxClick={(e) => e.button === 1 && close(tab.key)}
              title={tab.cwd || "~"}
              className={cx(
                "group flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border pr-1 pl-2",
                tab.key === activeKey ? "border-accent/50 bg-accent/[0.06] text-fg" : "border-transparent text-muted hover:text-fg",
              )}
            >
              {tab.shell.name}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  close(tab.key);
                }}
                className="rounded-sm p-0.5 text-dim hover:bg-white/10 hover:text-fg"
                title={t("killTerminal")}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
        <button onClick={() => add()} className="ml-1 p-1 text-muted hover:text-accent-soft" title={t("newTerminal")}>
          <Plus size={14} />
        </button>
        <Dropdown
          width="w-52"
          trigger={() => (
            <button className="p-1 text-muted hover:text-fg" title={t("chooseShell")}>
              <ChevronDown size={14} />
            </button>
          )}
        >
          {(closeMenu) => (
            <>
              {shells?.length === 0 && <div className="px-2.5 py-1.5 text-[12px] text-dim">{t("noShells")}</div>}
              {shells?.map((sh) => (
                <MenuItem
                  key={sh.id}
                  onClick={() => {
                    add(sh.id);
                    closeMenu();
                  }}
                >
                  <SquareTerminal size={13} className="text-muted" />
                  <span>{sh.name}</span>
                  <span className="ml-auto truncate font-mono text-[10px] text-dim" title={sh.path}>
                    {sh.id === preferred || (!preferred && sh.isDefault) ? t("defaultLabel") : ""}
                  </span>
                </MenuItem>
              ))}
            </>
          )}
        </Dropdown>
        <div className="flex-1" />
        <button
          onClick={() => setGitBar((v) => !v)}
          className={cx("p-1 hover:text-fg", gitBar ? "text-accent-soft" : "text-muted")}
          title={t("gitBarToggle")}
        >
          <GitBranch size={13} />
        </button>
        {activeKey !== null && (
          <button onClick={() => close(activeKey)} className="p-1 text-muted hover:text-rose-400" title={t("killTerminal")}>
            <Trash2 size={13} />
          </button>
        )}
        <button onClick={() => setOpen(false)} className="p-1 text-muted hover:text-fg" title={t("hidePanel")}>
          <X size={14} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        {gitBar && <TerminalGitBar exec={exec} />}
        <div className="relative min-w-0 flex-1">
          {tabs.map((tab) => (
            <TerminalView
              key={tab.key}
              tab={tab}
              active={open && tab.key === activeKey}
              onExit={() => close(tab.key)}
              onReady={onReady}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
