import { invoke, isTauri } from "@tauri-apps/api/core";
import type { BodyType, KV, RequestItem, ResponseData } from "../types";
import { uid } from "./util";

/** Substitui {{variavel}} pelos valores do ambiente ativo. */
export function interpolate(text: string, vars: KV[]) {
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (match, name) => {
    const v = vars.find((x) => x.enabled && x.key === name);
    return v ? v.value : match;
  });
}

export function buildUrl(req: RequestItem, vars: KV[]) {
  const base = interpolate(req.url.trim(), vars);
  const qs = req.params
    .filter((p) => p.enabled && p.key)
    .map((p) => `${encodeURIComponent(interpolate(p.key, vars))}=${encodeURIComponent(interpolate(p.value, vars))}`)
    .join("&");
  if (!qs) return base;
  return base + (base.includes("?") ? "&" : "?") + qs;
}

/** Content-Type enviado quando a requisição não define um (multipart: o Rust gera, com o boundary). */
export const CONTENT_TYPES: Record<BodyType, string | null> = {
  none: null,
  json: "application/json",
  text: "text/plain",
  xml: "application/xml",
  form: "application/x-www-form-urlencoded",
  multipart: null,
  binary: "application/octet-stream",
};

const activeRows = (rows: KV[]) => rows.filter((r) => r.enabled && r.key);

export function hasBody(req: RequestItem) {
  if (req.method === "GET" || req.method === "HEAD") return false;
  switch (req.bodyType) {
    case "none":
      return false;
    case "form":
      return activeRows(req.form).length > 0;
    case "multipart":
      return activeRows(req.multipart).length > 0;
    case "binary":
      return req.bodyFile.trim().length > 0;
    default:
      return req.body.trim().length > 0;
  }
}

/** Corpo no formato que o comando `send_request` do Rust espera. */
export type WireBody =
  | { type: "text"; content: string }
  | { type: "multipart"; parts: { name: string; value: string; file: boolean }[] }
  | { type: "file"; path: string };

export function buildBody(req: RequestItem, vars: KV[]): WireBody | null {
  if (!hasBody(req)) return null;
  const i = (s: string) => interpolate(s, vars);
  switch (req.bodyType) {
    case "form":
      return {
        type: "text",
        content: new URLSearchParams(activeRows(req.form).map((f) => [i(f.key), i(f.value)])).toString(),
      };
    case "multipart":
      return {
        type: "multipart",
        parts: activeRows(req.multipart).map((f) => ({ name: i(f.key), value: i(f.value), file: f.type === "file" })),
      };
    case "binary":
      return { type: "file", path: i(req.bodyFile) };
    default:
      return { type: "text", content: i(req.body) };
  }
}

/** Argumentos de corpo do cURL. `i` resolve variáveis (ou devolve o texto como está, na documentação). */
export function curlBodyArgs(req: RequestItem, i: (s: string) => string = (s) => s) {
  const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  if (!hasBody(req)) return [];
  switch (req.bodyType) {
    case "form":
      return activeRows(req.form).map((f) => `--data-urlencode ${q(`${i(f.key)}=${i(f.value)}`)}`);
    case "multipart":
      return activeRows(req.multipart).map((f) =>
        f.type === "file" ? `-F ${q(`${i(f.key)}=@${i(f.value)}`)}` : `--form-string ${q(`${i(f.key)}=${i(f.value)}`)}`,
      );
    case "binary":
      return [`--data-binary ${q(`@${i(req.bodyFile)}`)}`];
    default:
      return [`--data ${q(i(req.body))}`];
  }
}

export function buildHeaders(req: RequestItem, vars: KV[]): [string, string][] {
  const headers: [string, string][] = req.headers
    .filter((h) => h.enabled && h.key)
    .map((h) => [interpolate(h.key, vars), interpolate(h.value, vars)]);
  const has = (name: string) => headers.some(([k]) => k.toLowerCase() === name);

  if (req.auth.type === "bearer" && req.auth.token && !has("authorization")) {
    headers.push(["Authorization", `Bearer ${interpolate(req.auth.token, vars)}`]);
  }
  if (req.auth.type === "basic" && !has("authorization")) {
    const cred = `${interpolate(req.auth.username, vars)}:${interpolate(req.auth.password, vars)}`;
    headers.push(["Authorization", `Basic ${btoa(cred)}`]);
  }
  const contentType = CONTENT_TYPES[req.bodyType];
  if (contentType && hasBody(req) && !has("content-type")) {
    headers.push(["Content-Type", contentType]);
  }
  return headers;
}

export function toCurl(req: RequestItem, vars: KV[]) {
  const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  const parts = [`curl -X ${req.method} ${q(buildUrl(req, vars))}`];
  for (const [k, v] of buildHeaders(req, vars)) parts.push(`  -H ${q(`${k}: ${v}`)}`);
  for (const arg of curlBodyArgs(req, (s) => interpolate(s, vars))) parts.push(`  ${arg}`);
  return parts.join(" \\\n");
}

interface RustResponse {
  status: number;
  status_text: string;
  headers: [string, string][];
  body: string;
  time_ms: number;
  size: number;
}

/** Igual ao REQUEST_TIMEOUT do Rust. */
export const REQUEST_TIMEOUT_S = 30;

export class InvalidUrlError extends Error {
  constructor(public url: string) {
    super(`Invalid URL: ${url}`);
  }
}

/** No navegador (`npm run dev`) não há acesso a arquivos locais pelo caminho. */
export class FileInBrowserError extends Error {
  constructor() {
    super("File bodies require the desktop app");
  }
}

export class CancelledError extends Error {
  constructor() {
    super("Request cancelled");
  }
}

/** Funções que cancelam a requisição em andamento, por ID de requisição. */
const inflight = new Map<string, () => void>();

/** Cancela a requisição em andamento (se houver). */
export function cancelRequest(requestId: string) {
  inflight.get(requestId)?.();
}

export async function sendRequest(req: RequestItem, vars: KV[]): Promise<ResponseData> {
  const url = buildUrl(req, vars);
  const headers = buildHeaders(req, vars);
  const body = buildBody(req, vars);

  if (!/^https?:\/\//i.test(url)) {
    throw new InvalidUrlError(url);
  }

  // No app desktop a requisição sai pelo Rust (sem CORS).
  if (isTauri()) {
    const callId = uid();
    inflight.set(req.id, () => void invoke("cancel_request", { id: callId }));
    let r: RustResponse;
    try {
      r = await invoke<RustResponse>("send_request", {
        id: callId,
        req: { method: req.method, url, headers, body },
      });
    } catch (e) {
      if (e === "cancelled") throw new CancelledError();
      throw e;
    } finally {
      inflight.delete(req.id);
    }
    return {
      status: r.status,
      statusText: r.status_text,
      headers: r.headers,
      body: r.body,
      timeMs: r.time_ms,
      size: r.size,
    };
  }

  // Fallback para `npm run dev` no navegador (sujeito a CORS).
  let fetchBody: BodyInit | null = null;
  if (body?.type === "text") fetchBody = body.content;
  else if (body?.type === "multipart") {
    if (body.parts.some((p) => p.file)) throw new FileInBrowserError();
    const fd = new FormData();
    for (const p of body.parts) fd.append(p.name, p.value);
    fetchBody = fd;
  } else if (body?.type === "file") throw new FileInBrowserError();

  const controller = new AbortController();
  inflight.set(req.id, () => controller.abort());
  const started = performance.now();
  let res: Response;
  let buf: ArrayBuffer;
  try {
    res = await fetch(url, {
      method: req.method,
      headers,
      body: fetchBody,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_S * 1000)]),
    });
    buf = await res.arrayBuffer();
  } catch (e) {
    if (controller.signal.aborted) throw new CancelledError();
    throw e;
  } finally {
    inflight.delete(req.id);
  }
  return {
    status: res.status,
    statusText: res.statusText,
    headers: [...res.headers.entries()],
    body: new TextDecoder().decode(buf),
    timeMs: Math.round(performance.now() - started),
    size: buf.byteLength,
  };
}
