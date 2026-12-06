import { forwardRef, useState } from "react";
import { BookOpen, Briefcase, Check, ChevronDown, FileDown, FolderGit2, PanelLeftClose, PanelLeftOpen, ChevronRight, Copy, Folder, FolderOpen, History, Pencil, Plus, Search, Settings, Trash2 } from "lucide-react";
import { InlineRename, useMenu, type MenuEntry } from "./ContextMenu";
import { useT } from "../i18n";
import { useStore } from "../store";
import { cx, timeAgo } from "../lib/util";
import { Dropdown, LogoMark, MenuItem, MethodLabel } from "./ui";
import { ImportDialog } from "./ImportDialog";

function Logo({ onCollapse, title }: { onCollapse: () => void; title: string }) {
  return (
    <div className="flex items-center gap-2.5 px-5 py-5 compact:py-3.5">
      <LogoMark className="size-8 compact:size-7" />
      <span className="text-[22px] compact:text-[19px] font-bold tracking-tight">reqlab</span>
      <button onClick={onCollapse} className="ml-auto rounded-md p-1 text-muted hover:bg-white/5 hover:text-fg" title={title}>
        <PanelLeftClose size={16} />
      </button>
    </div>
  );
}

/** Barra recolhida: só ícones. */
function Rail({ onImport, searchRef }: { onImport: () => void; searchRef: React.ForwardedRef<HTMLInputElement> }) {
  const s = useStore();
  const t = useT();
  const expand = (then?: () => void) => {
    s.setSidebarCollapsed(false);
    if (then) setTimeout(then, 0);
  };
  const btn = (active = false) =>
    cx(
      "flex size-10 compact:size-9 items-center justify-center rounded-lg border transition-colors",
      active ? "border-accent/70 bg-accent/[0.08] text-accent-soft" : "border-transparent text-muted hover:border-line-strong hover:text-fg",
    );
  return (
    <aside className="flex w-[60px] shrink-0 flex-col items-center gap-1.5 border-r border-line bg-sidebar py-4 compact:py-3">
      <LogoMark className="mb-2 size-8 compact:size-7" />
      <button className={btn()} onClick={() => expand()} title={`${t("expandSidebar")} (Ctrl+B)`}>
        <PanelLeftOpen size={17} />
      </button>
      <div className="my-1.5 w-7 border-t border-line" />
      <button
        className={btn()}
        onClick={() => expand(() => typeof searchRef === "object" && searchRef?.current?.focus())}
        title={`${t("search")} (Ctrl+K)`}
      >
        <Search size={17} />
      </button>
      <button className={btn()} onClick={() => s.newRequest()} title={`${t("newRequest")} (Ctrl+N)`}>
        <Plus size={17} />
      </button>
      <button className={btn()} onClick={onImport} title={t("importTitle")}>
        <FileDown size={17} />
      </button>
      <button className={btn(s.view === "workspace")} onClick={() => s.setView(s.view === "workspace" ? "requests" : "workspace")} title={t("workspaceSettings")}>
        <FolderGit2 size={17} />
      </button>
      <div className="flex-1" />
      <button className={btn(s.view === "docs")} onClick={() => s.setView(s.view === "docs" ? "requests" : "docs")} title={t("docs")}>
        <BookOpen size={17} />
      </button>
      <button
        className={btn(s.view === "settings")}
        onClick={() => s.setView(s.view === "settings" ? "requests" : "settings")}
        title={`${t("settings")} (Ctrl+,)`}
      >
        <Settings size={17} />
      </button>
    </aside>
  );
}

export const Sidebar = forwardRef<HTMLInputElement>(function Sidebar(_, searchRef) {
  const s = useStore();
  const t = useT();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const menu = useMenu();
  const isRenaming = (kind: "item" | "collection", id: string) => menu.renaming?.kind === kind && menu.renaming.id === id;

  const itemMenu = (id: string, name: string): MenuEntry[] => [
    { label: t("rename"), icon: <Pencil size={14} />, hint: "F2", onClick: () => menu.setRenaming({ kind: "item", id }) },
    { label: t("duplicate"), icon: <Copy size={14} />, onClick: () => s.duplicate(id) },
    "separator",
    {
      label: t("delete"),
      icon: <Trash2 size={14} />,
      danger: true,
      onClick: () => confirm(t("confirmDelete", { name })) && s.remove(id),
    },
  ];

  const deleteCollection = (id: string, name: string) => {
    const n = s.requests.filter((r) => r.collectionId === id).length;
    if (confirm(n ? t("confirmDeleteCollection", { name, n }) : t("confirmDelete", { name }))) s.removeCollection(id);
  };

  const collectionMenu = (id: string, name: string, expanded: boolean): MenuEntry[] => [
    { label: t("rename"), icon: <Pencil size={14} />, onClick: () => menu.setRenaming({ kind: "collection", id }) },
    { label: t("newRequestHere"), icon: <Plus size={14} />, onClick: () => s.newRequest(id) },
    "separator",
    { label: expanded ? t("collapse") : t("expand"), onClick: () => s.toggleCollection(id) },
    "separator",
    { label: t("deleteCollection"), icon: <Trash2 size={14} />, danger: true, onClick: () => deleteCollection(id, name) },
  ];
  const q = s.search.trim().toLowerCase();
  const ws = s.activeWorkspace();

  if (s.sidebarCollapsed)
    return (
      <>
        <Rail onImport={() => setImporting(true)} searchRef={searchRef} />
        {importing && <ImportDialog onClose={() => setImporting(false)} />}
      </>
    );

  return (
    <aside className="flex w-[244px] shrink-0 flex-col border-r border-line bg-sidebar">
      <Logo onCollapse={() => s.setSidebarCollapsed(true)} title={`${t("collapseSidebar")} (Ctrl+B)`} />

      <div className="px-4">
        <Dropdown
          width="w-[212px]"
          trigger={(open) => (
            <button
              className={cx(
                "flex h-11 compact:h-9 w-full items-center gap-3 rounded-lg border bg-panel px-2.5 text-[13px] font-medium",
                open ? "border-accent/60" : "border-line hover:border-accent/40",
              )}
            >
              <span className="flex size-7 items-center justify-center rounded-md border border-line-strong">
                <Briefcase size={14} className="text-muted" />
              </span>
              <span className="truncate">{ws.name}</span>
              <ChevronDown size={14} className="ml-auto shrink-0 text-muted" />
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="px-2.5 pt-1.5 pb-1 text-[11px] tracking-[0.12em] text-dim">{t("workspaces")}</div>
              {s.workspaces.map((w) => (
                <MenuItem
                  key={w.id}
                  onClick={() => {
                    s.setWorkspace(w.id);
                    close();
                  }}
                >
                  <Check size={14} className={cx("shrink-0", w.id === ws.id ? "text-accent-soft" : "invisible")} />
                  <span className="truncate">{w.name}</span>
                </MenuItem>
              ))}
              <div className="my-1 border-t border-line" />
              <MenuItem
                onClick={() => {
                  s.setView("workspace");
                  close();
                }}
              >
                <FolderGit2 size={14} className="text-muted" /> {t("workspaceSettings")}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  s.setView("docs");
                  close();
                }}
              >
                <BookOpen size={14} className="text-muted" /> {t("docs")}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  s.addWorkspace();
                  close();
                }}
              >
                <Plus size={14} className="text-muted" /> {t("newWorkspace")}
              </MenuItem>
            </>
          )}
        </Dropdown>

        <label className="mt-4 compact:mt-2 flex h-9 compact:h-8 items-center gap-2 rounded-lg px-1.5 text-[13px] text-muted focus-within:bg-panel focus-within:ring-1 focus-within:ring-accent/40">
          <Search size={15} />
          <input
            ref={searchRef}
            value={s.search}
            onChange={(e) => s.setSearch(e.target.value)}
            placeholder={t("search")}
            className="min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-muted"
          />
          <span className="kbd">Ctrl K</span>
        </label>
      </div>

      <div className="mt-4 compact:mt-2 border-t border-line" />

      <div className="flex items-center justify-between px-5 pt-5 compact:pt-3 pb-2">
        <span className="text-[11px] font-medium tracking-[0.14em] text-muted">{t("collections")}</span>
        <div className="flex items-center gap-2">
          <button onClick={() => setImporting(true)} className="text-muted hover:text-accent-soft" title={t("importTitle")}>
            <FileDown size={15} />
          </button>
          <button onClick={s.addCollection} className="text-muted hover:text-accent-soft" title={t("newCollection")}>
            <Plus size={16} />
          </button>
        </div>
      </div>
      {importing && <ImportDialog onClose={() => setImporting(false)} />}

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {s.collections.filter((c) => c.workspaceId === ws.id).map((c) => {
          const items = s.requests.filter(
            (r) => r.collectionId === c.id && (!q || r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q)),
          );
          if (q && items.length === 0) return null;
          const expanded = q ? true : c.expanded;
          return (
            <div key={c.id} className="mb-1">
              <div
                onContextMenu={(e) => menu.open(e, collectionMenu(c.id, c.name, expanded))}
                className="group flex h-9 compact:h-7 items-center gap-2 rounded-md px-1.5 text-[14px] hover:bg-white/[0.03]"
              >
                <button onClick={() => s.toggleCollection(c.id)} className="flex flex-1 items-center gap-2 text-left">
                  {expanded ? (
                    <ChevronDown size={13} className="text-muted" />
                  ) : (
                    <ChevronRight size={13} className="text-muted" />
                  )}
                  {expanded ? <FolderOpen size={16} className="text-muted" /> : <Folder size={16} className="text-muted" />}
                  {isRenaming("collection", c.id) ? (
                    <InlineRename value={c.name} onCommit={(name) => s.renameCollection(c.id, name)} className="w-full" />
                  ) : (
                    <span
                      className={cx("truncate", expanded ? "font-medium text-fg" : "text-fg/85")}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        menu.setRenaming({ kind: "collection", id: c.id });
                      }}
                    >
                      {c.name}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => s.newRequest(c.id)}
                  className="invisible text-muted hover:text-accent-soft group-hover:visible"
                  title={t("newRequest")}
                >
                  <Plus size={14} />
                </button>
                <button
                  onClick={() => deleteCollection(c.id, c.name)}
                  className="invisible text-muted hover:text-rose-400 group-hover:visible"
                  title={t("deleteCollection")}
                >
                  <Trash2 size={13} />
                </button>
              </div>

              {expanded && (
                <div className="mt-1 space-y-0.5">
                  {items.map((r) => {
                    const active = s.view === "requests" && s.activeTabId === r.id;
                    const dirty = !!s.drafts[r.id];
                    const name = s.drafts[r.id]?.name ?? r.name;
                    const method = s.drafts[r.id]?.method ?? r.method;
                    return (
                      <div
                        key={r.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => s.openRequest(r.id)}
                        onKeyDown={(e) => e.key === "Enter" && s.openRequest(r.id)}
                        onContextMenu={(e) => menu.open(e, itemMenu(r.id, name))}
                        onDoubleClick={() => menu.setRenaming({ kind: "item", id: r.id })}
                        className={cx(
                          "flex h-9 compact:h-7 w-full cursor-pointer items-center gap-3 rounded-lg border pr-3 pl-6 text-left text-[13px] transition-colors",
                          active
                            ? "border-accent/70 bg-accent/[0.07] text-fg"
                            : "border-transparent text-muted hover:bg-white/[0.03] hover:text-fg",
                        )}
                      >
                        <MethodLabel method={method} className="w-9 shrink-0" />
                        {isRenaming("item", r.id) ? (
                          <InlineRename value={name} onCommit={(n) => s.renameRequest(r.id, n)} className="w-full" />
                        ) : (
                          <span className={cx("truncate", active && "font-medium")}>{name}</span>
                        )}
                        {dirty && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-accent-soft" title={t("unsaved")} />}
                      </div>
                    );
                  })}
                  {items.length === 0 && <div className="py-1.5 pl-11 text-[12px] text-dim">{t("empty")}</div>}
                </div>
              )}
            </div>
          );
        })}
        {!q && !s.collections.some((c) => c.workspaceId === ws.id) && (
          <button onClick={s.addCollection} className="flex w-full items-center gap-2 px-2 py-2 text-left text-[12px] text-dim hover:text-accent-soft">
            <Plus size={13} /> {t("noCollections")}
          </button>
        )}
        {!q && !s.collections.some((c) => c.workspaceId === ws.id) && (
          <button onClick={() => setImporting(true)} className="flex w-full items-center gap-2 px-2 py-2 text-left text-[12px] text-dim hover:text-accent-soft">
            <FileDown size={13} /> {t("importTitle")}
          </button>
        )}
      </nav>

      {historyOpen && (
        <div className="max-h-[40%] overflow-y-auto border-t border-line px-3 py-2">
          <div className="flex items-center justify-between px-2 py-1.5 text-[11px] tracking-[0.14em] text-muted">
            {t("recent")}
            {s.history.length > 0 && (
              <button onClick={s.clearHistory} className="hover:text-rose-400" title={t("clearHistory")}>
                <Trash2 size={13} />
              </button>
            )}
          </div>
          {s.history.length === 0 && <div className="px-2 py-2 text-[12px] text-dim">{t("noHistory")}</div>}
          {s.history.map((h) => (
            <button
              key={h.id}
              onClick={() => s.requests.some((r) => r.id === h.requestId) && s.openRequest(h.requestId)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-white/[0.03]"
            >
              <MethodLabel method={h.method} className="w-8 shrink-0" />
              <span className="truncate text-fg/85">{h.name}</span>
              <span
                className={cx(
                  "ml-auto font-mono text-[11px]",
                  h.status === 0 ? "text-rose-400" : h.status < 400 ? "text-emerald-400" : "text-amber-400",
                )}
              >
                {h.status || "ERR"}
              </span>
              <span className="w-9 text-right text-[11px] text-dim">{timeAgo(h.at, t("now"))}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex shrink-0 items-stretch border-t border-line">
        <button
          onClick={() => setHistoryOpen((o) => !o)}
          className="flex h-[52px] compact:h-11 flex-1 items-center gap-3 pr-3 pl-5 text-[14px] text-fg/90 hover:bg-white/[0.02]"
        >
          <History size={16} className="text-muted" />
          {t("history")}
          <ChevronRight size={15} className={cx("ml-auto text-muted transition-transform", historyOpen && "-rotate-90")} />
        </button>
        <button
          onClick={() => s.setView(s.view === "docs" ? "requests" : "docs")}
          title={t("docs")}
          className={cx(
            "my-2 mr-1.5 flex w-9 items-center justify-center rounded-lg border transition-colors",
            s.view === "docs"
              ? "border-accent/70 bg-accent/[0.08] text-accent-soft"
              : "border-transparent text-muted hover:border-line-strong hover:text-fg",
          )}
        >
          <BookOpen size={16} />
        </button>
        <button
          onClick={() => s.setView(s.view === "settings" ? "requests" : "settings")}
          title={`${t("settings")} (Ctrl+,)`}
          className={cx(
            "my-2 mr-3 flex w-9 items-center justify-center rounded-lg border transition-colors",
            s.view === "settings"
              ? "border-accent/70 bg-accent/[0.08] text-accent-soft"
              : "border-transparent text-muted hover:border-line-strong hover:text-fg",
          )}
        >
          <Settings size={16} />
        </button>
      </div>
    </aside>
  );
});
