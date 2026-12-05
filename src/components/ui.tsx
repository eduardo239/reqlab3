import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Method } from "../types";
import { cx } from "../lib/util";
import { useStore } from "../store";

export const methodColor: Record<Method, string> = {
  GET: "text-emerald-400",
  POST: "text-amber-400",
  PUT: "text-sky-400",
  PATCH: "text-cyan-300",
  DELETE: "text-rose-400",
  HEAD: "text-zinc-400",
  OPTIONS: "text-zinc-400",
};

export function MethodLabel({ method, className }: { method: Method; className?: string }) {
  return (
    <span className={cx("font-mono text-[10px] font-semibold tracking-wide", methodColor[method], className)}>
      {method === "DELETE" ? "DEL" : method === "OPTIONS" ? "OPT" : method}
    </span>
  );
}

export function Tab({
  active,
  onClick,
  children,
  count,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  count?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex h-8 compact:h-7 items-center gap-1.5 rounded-md border px-2.5 text-[13px] transition-colors",
        active
          ? "border-accent/60 bg-accent/[0.06] font-medium text-fg"
          : "border-transparent text-muted hover:text-fg",
      )}
    >
      {children}
      {count !== undefined && count > 0 && (
        <span className={cx("text-[11px]", active ? "text-accent-soft" : "text-dim")}>{count}</span>
      )}
    </button>
  );
}

export function StepChip({ n }: { n: string }) {
  return (
    <span className="rounded-md border border-accent/40 bg-accent/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-accent-soft">
      {n}
    </span>
  );
}

/** Menu suspenso simples com fechamento ao clicar fora. */
export function Dropdown({
  trigger,
  children,
  align = "left",
  width = "w-48",
}: {
  trigger: (open: boolean) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <div onClick={() => setOpen((o) => !o)}>{trigger(open)}</div>
      {open && (
        <div
          className={cx(
            "absolute top-full z-50 mt-1.5 rounded-lg border border-line-strong bg-panel-2 p-1 shadow-2xl shadow-black/60",
            align === "right" ? "right-0" : "left-0",
            width,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  onClick,
  children,
  danger,
}: {
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-white/5",
        danger ? "text-rose-400" : "text-fg",
      )}
    >
      {children}
    </button>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        className="w-[640px] max-w-[90vw] rounded-xl border border-accent/30 bg-panel shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <button onClick={onClose} className="text-muted hover:text-fg">
            ✕
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/** Marca do app — segue a cor de destaque. */
export function LogoMark({ className }: { className?: string }) {
  const rounded = useStore((s) => s.settings.rounded);
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx={rounded ? 8 : 0} fill="var(--color-panel)" stroke="var(--color-accent)" strokeWidth="2" />
      <path
        d="M6 17h5l2.5-6 4 11 2.5-5H26"
        fill="none"
        stroke="var(--color-accent-soft)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative h-6 w-11 shrink-0 rounded-full border transition-colors",
        checked ? "border-accent bg-accent/25" : "border-line-strong bg-panel-2",
      )}
    >
      <span
        className={cx(
          "absolute top-1/2 size-4 -translate-y-1/2 rounded-full transition-all",
          checked ? "left-[22px] bg-accent-soft" : "left-[3px] bg-muted",
        )}
      />
    </button>
  );
}

export function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return { copied, copy };
}
