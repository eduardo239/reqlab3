import { invoke } from "@tauri-apps/api/core";
import type { Auth, BodyType, Collection, KV, Method, RequestItem } from "../types";
import { BODY_TYPES, METHODS } from "../types";
import { uid } from "./util";

// Cada coleção vira `<pasta do workspace>/reqlab/collections/<nome>.json` (ver src-tauri/src/files.rs).
// Só o que está salvo entra no arquivo — rascunhos não salvos ficam fora.

export interface CollectionFile {
  name: string;
  content: string;
}

const FILE_VERSION = 1;

/** Valores que são só referências `{{variavel}}` podem ir para o Git; segredos literais não. */
export const isVarRef = (v: string) => /^\s*(\{\{\s*[\w.-]+\s*\}\}\s*)+$/.test(v);
const keepIfVar = (v: string) => (v && isVarRef(v) ? v : "");
const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|x-api-key|api-key|x-auth-token)$/i;

export function sanitizeAuth(a: Auth): Auth {
  return { type: a.type, token: keepIfVar(a.token), username: a.username, password: keepIfVar(a.password) };
}

export const sanitizeHeaders = (rows: KV[]) =>
  rows.map((h) => (SECRET_HEADER.test(h.key.trim()) ? { ...h, value: keepIfVar(h.value) } : h));

export function slug(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "collection"
  );
}

/** Arquivos (nome + JSON) das coleções de um workspace, na ordem da barra lateral. */
export function buildFiles(collections: Collection[], requests: RequestItem[], workspaceId: string) {
  const used = new Set<string>();
  return collections
    .filter((c) => c.workspaceId === workspaceId)
    .map((c) => {
      let base = slug(c.name);
      if (used.has(base)) base = `${base}-${slug(c.id).slice(0, 8)}`;
      used.add(base);
      const data = {
        reqlab: FILE_VERSION,
        id: c.id,
        name: c.name,
        requests: requests
          .filter((r) => r.collectionId === c.id)
          .map((r) => ({
            id: r.id,
            name: r.name,
            description: r.description,
            method: r.method,
            url: r.url,
            params: r.params,
            headers: sanitizeHeaders(r.headers),
            bodyType: r.bodyType,
            body: r.body,
            form: r.form,
            multipart: r.multipart,
            bodyFile: r.bodyFile,
            auth: sanitizeAuth(r.auth),
          })),
      };
      return { collectionId: c.id, name: `${base}.json`, content: JSON.stringify(data, null, 2) + "\n" };
    });
}

const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);

function parseKV(rows: unknown): KV[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      id: str(r.id) || uid(),
      enabled: r.enabled !== false,
      key: str(r.key),
      value: str(r.value),
      description: str(r.description),
      ...(r.type === "file" ? { type: "file" as const } : {}),
    }));
}

/** Lê os arquivos da pasta e devolve coleções/requisições prontas para o store (arquivos inválidos são ignorados). */
export function parseFiles(files: CollectionFile[], workspaceId: string) {
  const collections: Collection[] = [];
  const requests: RequestItem[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(f.content);
      if (!data || typeof data !== "object" || typeof data.reqlab !== "number") throw new Error();
    } catch {
      skipped.push(f.name);
      continue;
    }
    const col: Collection = {
      id: str(data.id) || uid(),
      workspaceId,
      name: str(data.name) || f.name.replace(/\.json$/, ""),
      expanded: false,
    };
    collections.push(col);
    for (const raw of Array.isArray(data.requests) ? data.requests : []) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      const a = (r.auth ?? {}) as Record<string, unknown>;
      const method = METHODS.includes(r.method as Method) ? (r.method as Method) : "GET";
      const authType = a.type === "bearer" || a.type === "basic" ? a.type : "none";
      requests.push({
        id: str(r.id) || uid(),
        collectionId: col.id,
        name: str(r.name) || "Request",
        description: str(r.description),
        method,
        url: str(r.url),
        params: parseKV(r.params),
        headers: parseKV(r.headers),
        body: str(r.body),
        // Arquivos sem bodyType são de antes dos tipos de corpo: eram enviados como JSON.
        bodyType: BODY_TYPES.includes(r.bodyType as BodyType) ? (r.bodyType as BodyType) : "json",
        form: parseKV(r.form),
        multipart: parseKV(r.multipart),
        bodyFile: str(r.bodyFile),
        auth: { type: authType, token: str(a.token), username: str(a.username), password: str(a.password) },
      });
    }
  }
  return { collections, requests, skipped };
}

export const readCollectionFiles = (path: string) => invoke<CollectionFile[]>("collections_read", { path });
