import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { cx } from "../lib/util";

export type MenuEntry =
  | { label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string }
  | "separator";

/** O que está sendo renomeado inline, e onde (aba, sidebar ou coleção). */
export type Renaming = { kind: "tab" | "item" | "collection"; id: string } | null;

interface MenuState {
  menu: { x: number; y: number; items: MenuEntry[] } | null;
  renaming: Renaming;
  open: (e: React.MouseEvent, items: MenuEntry[]) => void;
  close: () => void;
  setRenaming: (r: Renaming) => void;
}

export const useMenu = create<MenuState>((set) => ({
  menu: null,
  renaming: null,
  open: (e, items) => {
    e.preventDefault();
    e.stopPropagation();
    set({ menu: { x: e.clientX, y: e.clientY, items } });
  },
  close: () => set({ menu: null }),
  setRenaming: (renaming) => set({ renaming }),
}));

/** Menu de contexto global (botão direito). Renderizado uma vez no App. */
export function ContextMenu() {
  const { menu, close } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  // Mantém o menu dentro da janela.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    setPos({
      x: Math.min(menu.x, window.innerWidth - width - 8),
      y: Math.min(menu.y, window.innerHeight - height - 8),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    window.addEventListener("wheel", close, { passive: true });
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("wheel", close);
    };
  }, [menu, close]);

  if (!menu) return null;
  return (
    <div
      ref={ref}
      role="menu"
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-[200] min-w-52 rounded-lg border border-line-strong bg-panel-2 p-1 shadow-2xl shadow-black/60"
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.items.map((item, i) =>
        item === "separator" ? (
          <div key={i} className="my-1 border-t border-line" />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              close();
              item.onClick();
            }}
            className={cx(
              "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-white/5 disabled:pointer-events-none disabled:opacity-40",
              item.danger ? "text-rose-400" : "text-fg",
            )}
          >
            <span className="flex w-4 justify-center text-muted">{item.icon}</span>
            {item.label}
            {item.hint && <span className="ml-auto pl-4 font-mono text-[11px] text-dim">{item.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
}

/** Campo de edição inline: Enter confirma, Esc cancela, perder o foco confirma. */
export function InlineRename({
  value,
  onCommit,
  className,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
}) {
  const setRenaming = useMenu((s) => s.setRenaming);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    if (v !== null && v.trim() && v !== value) onCommit(v.trim());
    setRenaming(null);
  };
  return (
    <input
      autoFocus
      defaultValue={value}
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        if (e.key === "Escape") finish(null);
      }}
      className={cx("min-w-0 rounded-sm border border-accent/60 bg-panel px-1 text-fg outline-none", className)}
    />
  );
}
