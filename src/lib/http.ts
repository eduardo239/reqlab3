import { invoke, isTauri } from "@tauri-apps/api/core";
import type { KV, RequestItem, ResponseData } from "../types";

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

export function hasBody(req: RequestItem) {
  return req.method !== "GET" && req.method !== "HEAD" && req.body.trim().length > 0;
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
  if (hasBody(req) && !has("content-type")) {
    headers.push(["Content-Type", "application/json"]);
  }
  return headers;
}

export function toCurl(req: RequestItem, vars: KV[]) {
  const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  const parts = [`curl -X ${req.method} ${q(buildUrl(req, vars))}`];
  for (const [k, v] of buildHeaders(req, vars)) parts.push(`  -H ${q(`${k}: ${v}`)}`);
  if (hasBody(req)) parts.push(`  --data ${q(interpolate(req.body, vars))}`);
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

export async function sendRequest(req: RequestItem, vars: KV[]): Promise<ResponseData> {
  const url = buildUrl(req, vars);
  const headers = buildHeaders(req, vars);
  const body = hasBody(req) ? interpolate(req.body, vars) : null;

  if (!/^https?:\/\//i.test(url)) {
    throw new InvalidUrlError(url);
  }

  // No app desktop a requisição sai pelo Rust (sem CORS).
  if (isTauri()) {
    const r = await invoke<RustResponse>("send_request", {
      req: { method: req.method, url, headers, body },
    });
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
  const started = performance.now();
  const res = await fetch(url, {
    method: req.method,
    headers,
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_S * 1000),
  });
  const buf = await res.arrayBuffer();
  return {
    status: res.status,
    statusText: res.statusText,
    headers: [...res.headers.entries()],
    body: new TextDecoder().decode(buf),
    timeMs: Math.round(performance.now() - started),
    size: buf.byteLength,
  };
}
