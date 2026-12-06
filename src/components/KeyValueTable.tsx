import { useState } from "react";
import { Eye, EyeOff, FileUp, Lock, LockOpen, Paperclip, Plus, Trash2, Type } from "lucide-react";
import { pickFile } from "../lib/native";
import type { KV } from "../types";
import { baseName, cx, kv } from "../lib/util";
import { useT } from "../i18n";

interface Props {
  rows: KV[];
  onChange: (rows: KV[]) => void;
  addLabel: string;
  showDescription?: boolean;
  keyPlaceholder?: string;
  /** Permite trocar o valor de cada linha por um arquivo local (multipart). */
  allowFiles?: boolean;
  /** Permite marcar cada linha como secreta (valor mascarado; variáveis de ambiente). */
  allowSecret?: boolean;
  /** Versão estreita (painéis laterais). */
  dense?: boolean;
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

export function KeyValueTable({ rows, onChange, addLabel, showDescription = true, keyPlaceholder, allowFiles, allowSecret, dense }: Props) {
  const t = useT();
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const toggleReveal = (id: string) =>
    setRevealed((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const update = (id: string, patch: Partial<KV>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const allOn = rows.length > 0 && rows.every((r) => r.enabled);
  const cols = dense
    ? "grid-cols-[24px_minmax(0,1fr)_minmax(0,1.3fr)_20px]"
    : showDescription
      ? "grid-cols-[40px_1fr_1fr_1.2fr_32px]"
      : "grid-cols-[40px_1fr_1.4fr_32px]";
  const pad = dense ? "px-2.5 py-2 compact:py-1.5" : "px-3 py-2.5 compact:py-1.5";
  const input =
    "w-full min-w-0 bg-transparent font-mono text-[13px] text-fg outline-none placeholder:text-dim focus:text-accent-soft";

  return (
    <div>
      <div className="overflow-hidden rounded-lg border border-line">
        <div className={cx("grid items-center border-b border-line bg-panel-2 text-[12.5px] font-medium text-muted", pad, cols)}>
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
              "group grid items-center gap-x-2 border-b border-line last:border-b-0 hover:bg-white/[0.015]",
              pad,
              cols,
              !r.enabled && "opacity-50",
            )}
          >
            <Check checked={r.enabled} onChange={(v) => update(r.id, { enabled: v })} />
            <input className={input} value={r.key} placeholder={keyPlaceholder ?? t("keyPh")} onChange={(e) => update(r.id, { key: e.target.value })} />
            {allowFiles ? (
              <div className="flex min-w-0 items-center gap-2">
                <button
                  onClick={() => update(r.id, { type: r.type === "file" ? "text" : "file", value: "" })}
                  className="shrink-0 text-dim hover:text-accent-soft"
                  title={r.type === "file" ? t("switchToText") : t("switchToFile")}
                >
                  {r.type === "file" ? <Type size={14} /> : <Paperclip size={14} />}
                </button>
                {r.type === "file" ? (
                  <button
                    onClick={async () => {
                      const path = await pickFile();
                      if (path) update(r.id, { value: path });
                    }}
                    title={r.value || undefined}
                    className={cx(
                      "flex min-w-0 items-center gap-1.5 truncate font-mono text-[13px] hover:text-accent-soft",
                      r.value ? "text-fg" : "text-dim",
                    )}
                  >
                    <FileUp size={13} className="shrink-0" />
                    <span className="truncate">{r.value ? baseName(r.value) : t("chooseFile")}</span>
                  </button>
                ) : (
                  <input className={input} value={r.value} placeholder={t("valuePh")} onChange={(e) => update(r.id, { value: e.target.value })} />
                )}
              </div>
            ) : allowSecret ? (
              <div className="flex min-w-0 items-center gap-2">
                <button
                  onClick={() => update(r.id, { secret: !r.secret })}
                  className={cx("shrink-0", r.secret ? "text-accent-soft" : "text-dim hover:text-accent-soft")}
                  title={r.secret ? t("makePlain") : t("makeSecret")}
                >
                  {r.secret ? <Lock size={14} /> : <LockOpen size={14} />}
                </button>
                <input
                  className={input}
                  type={r.secret && !revealed.has(r.id) ? "password" : "text"}
                  autoComplete="off"
                  spellCheck={false}
                  value={r.value}
                  placeholder={t("valuePh")}
                  onChange={(e) => update(r.id, { value: e.target.value })}
                />
                {r.secret && (
                  <button
                    onClick={() => toggleReveal(r.id)}
                    className="shrink-0 text-dim hover:text-accent-soft"
                    title={revealed.has(r.id) ? t("hideValue") : t("showValue")}
                  >
                    {revealed.has(r.id) ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                )}
              </div>
            ) : (
              <input className={input} value={r.value} placeholder={t("valuePh")} onChange={(e) => update(r.id, { value: e.target.value })} />
            )}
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
