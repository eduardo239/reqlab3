import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AlertTriangle, ChevronDown, Copy, CopyX, Lock, Minus, Pencil, Plus, SaveAll, Settings2, Square, X } from "lucide-react";
import { InlineRename, useMenu, type MenuEntry } from "./ContextMenu";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { useStore } from "../store";
import { cx } from "../lib/util";
import { Dropdown, MenuItem, MethodLabel, Modal } from "./ui";
import { KeyValueTable } from "./KeyValueTable";

function WindowControls() {
  const t = useT();
  if (!isTauri()) return null;
  const win = getCurrentWindow();
  const btn = "flex h-full w-11 items-center justify-center text-muted hover:bg-white/5 hover:text-fg";
  return (
    <div className="-mr-4 ml-2 flex h-full self-stretch">
      <button className={btn} onClick={() => win.minimize()} title={t("minimize")}>
        <Minus size={15} />
      </button>
      <button className={btn} onClick={() => win.toggleMaximize()} title={t("maximize")}>
        <Square size={12} />
      </button>
      <button className={cx(btn, "hover:!bg-rose-600 hover:!text-white")} onClick={() => win.close()} title={t("close")}>
        <X size={16} />
      </button>
    </div>
  );
}

export function TopBar() {
  const s = useStore();
  const env = s.activeEnv();
  const t = useT();
  const [editingEnv, setEditingEnv] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  const dirtyCount = Object.keys(s.drafts).length;
  const menu = useMenu();

  const tabMenu = (id: string): MenuEntry[] => {
    const idx = s.openTabs.indexOf(id);
    return [
      { label: t("rename"), icon: <Pencil size={14} />, hint: "F2", onClick: () => menu.setRenaming({ kind: "tab", id }) },
      { label: t("duplicate"), icon: <Copy size={14} />, onClick: () => s.duplicate(id) },
      "separator",
      { label: t("closeTab"), icon: <X size={14} />, hint: "Ctrl+W", onClick: () => s.closeTab(id) },
      { label: t("closeOthers"), onClick: () => s.closeOthers(id), disabled: s.openTabs.length < 2 },
      { label: t("closeRight"), onClick: () => s.closeToRight(id), disabled: idx === s.openTabs.length - 1 },
      { label: t("closeAll"), icon: <CopyX size={14} />, hint: "Ctrl+Shift+W", onClick: s.closeAll },
    ];
  };

  // Mantém a aba ativa visível quando há muitas abas abertas.
  useEffect(() => {
    tabsRef.current
      ?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [s.activeTabId, s.openTabs.length]);

  return (
    <header data-tauri-drag-region className="flex h-16 compact:h-12 shrink-0 items-center gap-2 border-b border-line bg-bg px-6 pr-4">
      {/* Barra de rolagem oculta (ela ficava por cima das abas); roda do mouse rola na horizontal. */}
      <div
        ref={tabsRef}
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
        className="no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto"
      >
        {s.openTabs.map((id) => {
          const r = s.current(id);
          if (!r) return null;
          const active = s.view === "requests" && id === s.activeTabId;
          return (
            <div
              key={id}
              data-active={id === s.activeTabId}
              onClick={() => s.openRequest(id)}
              onAuxClick={(e) => e.button === 1 && s.closeTab(id)}
              onContextMenu={(e) => menu.open(e, tabMenu(id))}
              onDoubleClick={() => menu.setRenaming({ kind: "tab", id })}
              className={cx(
                "group flex h-[34px] compact:h-[30px] shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border pr-2 pl-3 text-[13px]",
                active
                  ? "border-accent/60 bg-accent/[0.06] font-medium text-fg"
                  : "border-line text-muted hover:border-line-strong hover:text-fg",
              )}
            >
              <MethodLabel method={r.method} />
              {menu.renaming?.kind === "tab" && menu.renaming.id === id ? (
                <InlineRename value={r.name} onCommit={(name) => s.renameRequest(id, name)} className="w-40" />
              ) : (
                <span className="max-w-40 truncate">{r.name}</span>
              )}
              {s.drafts[id] && <span className="size-1.5 rounded-full bg-accent-soft" />}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  s.closeTab(id);
                }}
                className={cx("rounded-sm p-0.5 text-dim hover:bg-white/10 hover:text-fg", !active && "invisible group-hover:visible")}
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
        <button onClick={() => s.newRequest()} className="ml-1 shrink-0 p-1.5 text-muted hover:text-accent-soft" title={t("newTab")}>
          <Plus size={17} />
        </button>
        {s.openTabs.length > 1 && (
          <button onClick={s.closeAll} className="shrink-0 p-1.5 text-muted hover:text-rose-400" title={t("closeAllTitle")}>
            <CopyX size={16} />
          </button>
        )}
      </div>

      <div data-tauri-drag-region className="h-full flex-1" />

      {dirtyCount > 0 && (
        <button className="btn border-accent/60 text-accent-soft" onClick={s.saveAll} title={t("saveAllTitle")}>
          <SaveAll size={15} /> {t("saveAll")}
          <span className="rounded-md bg-accent/15 px-1.5 font-mono text-[11px]">{dirtyCount}</span>
        </button>
      )}

      <Dropdown
        align="right"
        width="w-56"
        trigger={(open) => (
          <button className={cx("btn", open && "border-accent/60")}>
            <span className="size-2 rounded-full bg-accent shadow-[0_0_8px] shadow-accent/70" />
            {env.name}
            <ChevronDown size={14} className="text-muted" />
          </button>
        )}
      >
        {(close) => (
          <>
            <div className="px-2.5 pt-1.5 pb-1 text-[11px] tracking-[0.12em] text-dim">{t("environments")}</div>
            {s.environments.map((e) => (
              <MenuItem
                key={e.id}
                onClick={() => {
                  s.setEnv(e.id);
                  close();
                }}
              >
                <span className={cx("size-2 rounded-full", e.id === env.id ? "bg-accent" : "bg-line-strong")} />
                {e.name}
              </MenuItem>
            ))}
            <div className="my-1 border-t border-line" />
            <MenuItem
              onClick={() => {
                setEditingEnv(true);
                close();
              }}
            >
              <Settings2 size={14} className="text-muted" /> {t("editVariables")}
            </MenuItem>
          </>
        )}
      </Dropdown>

      <button className="btn" onClick={() => s.newRequest()}>
        <Plus size={15} /> {t("newRequest")}
      </button>

      <WindowControls />

      {editingEnv && (
        <Modal title={t("variablesTitle", { env: env.name })} onClose={() => setEditingEnv(false)}>
          <p className="mb-4 text-[13px] text-muted">
            {t("variablesHintBefore")}{" "}
            <code className="rounded-sm bg-accent/10 px-1 font-mono text-accent-soft">{`{{${t("namePh")}}}`}</code>{" "}
            {t("variablesHintAfter")}
          </p>
          <KeyValueTable
            rows={env.variables}
            onChange={(variables) => s.updateEnv(env.id, { variables })}
            addLabel={t("addVariable")}
            keyPlaceholder={t("namePh")}
            allowSecret
          />
          <p className="mt-4 flex items-start gap-2 text-[12.5px] text-muted">
            <Lock size={13} className="mt-0.5 shrink-0 text-dim" />
            {t("secretHint")}
          </p>
          {s.secretsStatus === "unavailable" && (
            <p className="mt-2 flex items-start gap-2 text-[12.5px] text-amber-400">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              {t("secretUnavailable")}
            </p>
          )}
        </Modal>
      )}
    </header>
  );
}
