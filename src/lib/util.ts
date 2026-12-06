import type { KV, RequestItem } from "../types";

export const uid = () => Math.random().toString(36).slice(2, 10);

export const kv = (key = "", value = "", description = "", enabled = true): KV => ({
  id: uid(),
  enabled,
  key,
  value,
  description,
});

/** Campos de corpo de uma requisição nova (JSON vazio = sem corpo). */
export const EMPTY_BODY: Pick<RequestItem, "body" | "bodyType" | "form" | "multipart" | "bodyFile"> = {
  body: "",
  bodyType: "json",
  form: [],
  multipart: [],
  bodyFile: "",
};

/** Último trecho de um caminho Windows ou Unix. */
export const baseName = (path: string) => path.split(/[\\/]/).pop() || path;

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function prettyJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

export function timeAgo(ts: number, now = "now") {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return now;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
