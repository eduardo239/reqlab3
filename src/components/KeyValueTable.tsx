import { Plus, Trash2 } from "lucide-react";
import type { KV } from "../types";
import { cx, kv } from "../lib/util";
import { useT } from "../i18n";

interface Props {
  rows: KV[];
  onChange: (rows: KV[]) => void;
  addLabel: string;
  showDescription?: boolean;
  keyPlaceholder?: string;
}

function Check({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cx(
        "flex size-4 items-center justify-center rounded-sm border transition-colors",
        checked ? "border-accent bg-accent/15 text-accent-soft" : "border-line-strong bg-transparent",
      )}
    >
      {checked && (
        <svg viewBox="0 0 12 12" className="size-2.5">
          <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}

export function KeyValueTable({ rows, onChange, addLabel, showDescription = true, keyPlaceholder }: Props) {
  const t = useT();
  const update = (id: string, patch: Partial<KV>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const allOn = rows.length > 0 && rows.every((r) => r.enabled);
  const cols = showDescription ? "grid-cols-[40px_1fr_1fr_1.2fr_32px]" : "grid-cols-[40px_1fr_1.4fr_32px]";
  const input =
    "w-full min-w-0 bg-transparent font-mono text-[13px] text-fg outline-none placeholder:text-dim focus:text-accent-soft";

  return (
    <div>
      <div className="overflow-hidden rounded-lg border border-line">
        <div className={cx("grid items-center border-b border-line bg-panel-2 px-3 py-2.5 compact:py-1.5 text-[12.5px] font-medium text-muted", cols)}>
          <Check checked={allOn} onChange={(v) => onChange(rows.map((r) => ({ ...r, enabled: v })))} />
          <span>{t("key")}</span>
          <span>{t("value")}</span>
          {showDescription && <span>{t("description")}</span>}
          <span />
        </div>
        {rows.length === 0 && <div className="px-4 py-5 text-center text-[13px] text-dim">{t("noItems")}</div>}
        {rows.map((r) => (
          <div
            key={r.id}
            className={cx(
              "group grid items-center gap-x-2 border-b border-line px-3 py-2.5 compact:py-1.5 last:border-b-0 hover:bg-white/[0.015]",
              cols,
              !r.enabled && "opacity-50",
            )}
          >
            <Check checked={r.enabled} onChange={(v) => update(r.id, { enabled: v })} />
            <input className={input} value={r.key} placeholder={keyPlaceholder ?? t("keyPh")} onChange={(e) => update(r.id, { key: e.target.value })} />
            <input className={input} value={r.value} placeholder={t("valuePh")} onChange={(e) => update(r.id, { value: e.target.value })} />
            {showDescription && (
              <input
                className={cx(input, "font-sans text-muted")}
                value={r.description}
                placeholder={t("descriptionPh")}
                onChange={(e) => update(r.id, { description: e.target.value })}
              />
            )}
            <button
              onClick={() => onChange(rows.filter((x) => x.id !== r.id))}
              className="invisible text-dim hover:text-rose-400 group-hover:visible"
              title={t("remove")}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>
      <button
        onClick={() => onChange([...rows, kv()])}
        className="mt-4 compact:mt-3 flex items-center gap-1.5 text-[13px] font-medium text-accent-soft hover:text-accent"
      >
        <Plus size={15} /> {addLabel}
      </button>
    </div>
  );
}
