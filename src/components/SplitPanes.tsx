import { useRef, useState, type ReactNode } from "react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { cx } from "../lib/util";

/** Dois painéis lado a lado com divisor arrastável (duplo clique volta ao meio). */
export function SplitPanes({ left, right }: { left: ReactNode; right: ReactNode }) {
  const ratio = useStore((s) => s.splitRatio);
  const setRatio = useStore((s) => s.setSplitRatio);
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = box.current;
    if (!el) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
    const rect = el.getBoundingClientRect();
    const move = (ev: PointerEvent) => setRatio((ev.clientX - rect.left) / rect.width);
    const up = () => {
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div ref={box} className={cx("flex min-h-0 min-w-0 flex-1", dragging && "cursor-col-resize select-none")}>
      <div className="flex min-w-0 flex-col [&>*]:flex-1" style={{ flexBasis: `${ratio * 100}%` }}>
        {left}
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        title={t("resizeHint")}
        onPointerDown={onPointerDown}
        onDoubleClick={() => setRatio(0.5)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setRatio(ratio - 0.02);
          if (e.key === "ArrowRight") setRatio(ratio + 0.02);
        }}
        tabIndex={0}
        className="group flex w-4 compact:w-3 shrink-0 cursor-col-resize items-center justify-center outline-none"
      >
        <span
          className={cx(
            "h-12 w-1 rounded-full transition-colors",
            dragging ? "bg-accent" : "bg-line-strong group-hover:bg-accent/60 group-focus-visible:bg-accent/60",
          )}
        />
      </div>
      <div className="flex min-w-0 flex-1 basis-0 flex-col [&>*]:flex-1">{right}</div>
    </div>
  );
}
