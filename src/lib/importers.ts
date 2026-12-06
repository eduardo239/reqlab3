import type { Auth, BodyType, KV, Method, RequestItem } from "../types";
import { METHODS } from "../types";
import { EMPTY_BODY, kv } from "./util";
import { parseFiles } from "./workspaceFiles";

// Importa requisições de outros formatos para o modelo do ReqLab:
//   - comandos cURL (um ou vários)
//   - coleções Postman v2.0/v2.1
//   - exportações do Insomnia (formato 4, JSON)
//   - OpenAPI 3.x e Swagger 2.0 (JSON ou YAML)
//   - arquivos de coleção do próprio ReqLab (reqlab/collections/*.json)
// Tudo roda no frontend; nada é enviado para fora.

export type ImportFormat = "curl" | "postman" | "insomnia" | "openapi" | "swagger" | "reqlab";

export type ImportedRequest = Omit<RequestItem, "id" | "collectionId">;

export interface ImportResult {
  format: ImportFormat;
  collections: { name: string; requests: ImportedRequest[] }[];
  /** Variáveis sugeridas para o ambiente ativo (ex.: base_url do OpenAPI). */
  variables: { key: string; value: string; description: string }[];
}

export class ImportError extends Error {
  constructor(
    public code: "unknown" | "parse" | "empty",
    message: string = code,
  ) {
    super(message);
  }
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, d = ""): string =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : d;

const NO_AUTH: Auth = { type: "none", token: "", username: "", password: "" };

export function blankRequest(patch: Partial<ImportedRequest> = {}): ImportedRequest {
  return {
    name: "Request",
    description: "",
    method: "GET",
    url: "",
    params: [],
    headers: [],
    ...EMPTY_BODY,
    auth: { ...NO_AUTH },
    ...patch,
  };
}

const toMethod = (m: unknown): Method | null => {
  const up = str(m).toUpperCase();
  return METHODS.includes(up as Method) ? (up as Method) : null;
};

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

/** Separa a query string da URL em parâmetros. */
export function splitUrl(raw: string): { url: string; params: KV[] } {
  const hash = raw.indexOf("#");
  const noHash = hash === -1 ? raw : raw.slice(0, hash);
  const i = noHash.indexOf("?");
  if (i === -1) return { url: noHash, params: [] };
  const params = noHash
    .slice(i + 1)
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf("=");
      return kv(safeDecode(eq === -1 ? pair : pair.slice(0, eq)), safeDecode(eq === -1 ? "" : pair.slice(eq + 1)));
    });
  return { url: noHash.slice(0, i), params };
}

const bodyTypeFor = (contentType: string, text: string): BodyType => {
  const ct = contentType.toLowerCase();
  if (ct.includes("json")) return "json";
  if (ct.includes("xml")) return "xml";
  if (ct.includes("x-www-form-urlencoded")) return "form";
  if (ct.includes("multipart/form-data")) return "multipart";
  if (ct) return "text";
  try {
    JSON.parse(text);
    return "json";
  } catch {
    return "text";
  }
};

const parseForm = (text: string) => splitUrl(`?${text}`).params;

/** Move um cabeçalho Authorization simples (Bearer/Basic) para a aba Auth. */
function extractAuth(req: ImportedRequest): ImportedRequest {
  const i = req.headers.findIndex((h) => h.enabled && h.key.toLowerCase() === "authorization");
  if (i === -1 || req.auth.type !== "none") return req;
  const value = req.headers[i].value.trim();
  const rest = req.headers.filter((_, j) => j !== i);
  const bearer = /^bearer\s+(.+)$/i.exec(value);
  if (bearer) return { ...req, headers: rest, auth: { ...NO_AUTH, type: "bearer", token: bearer[1] } };
  const basic = /^basic\s+([A-Za-z0-9+/=]+)$/i.exec(value);
  if (basic) {
    try {
      const decoded = atob(basic[1]);
      const c = decoded.indexOf(":");
      if (c !== -1)
        return { ...req, headers: rest, auth: { ...NO_AUTH, type: "basic", username: decoded.slice(0, c), password: decoded.slice(c + 1) } };
    } catch {
      /* não é base64 válido: mantém o cabeçalho */
    }
  }
  return req;
}

/** Remove o Content-Type padrão do tipo de corpo (o app já envia esse). */
function dropDefaultContentType(req: ImportedRequest): ImportedRequest {
  const defaults: Partial<Record<BodyType, RegExp>> = {
    json: /^application\/json\s*(;\s*charset=utf-8)?$/i,
    form: /^application\/x-www-form-urlencoded\s*(;\s*charset=utf-8)?$/i,
    multipart: /^multipart\/form-data/i,
  };
  const re = defaults[req.bodyType];
  if (!re) return req;
  return { ...req, headers: req.headers.filter((h) => !(h.key.toLowerCase() === "content-type" && re.test(h.value.trim()))) };
}

const finish = (req: ImportedRequest) => dropDefaultContentType(extractAuth(req));

// ───────────────────────────── cURL ─────────────────────────────

/** Divide um comando de shell em argumentos (aspas simples, duplas, $'...' e continuação de linha). */
export function shellSplit(input: string): string[] {
  const text = input.replace(/\\\r?\n/g, " ").replace(/\^\r?\n/g, " ");
  const out: string[] = [];
  let cur = "";
  let has = false;
  let i = 0;
  const ansi: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', "0": "\0" };
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      if (has) out.push(cur);
      cur = "";
      has = false;
      i++;
    } else if (c === "'") {
      const end = text.indexOf("'", i + 1);
      cur += text.slice(i + 1, end === -1 ? undefined : end);
      has = true;
      i = end === -1 ? text.length : end + 1;
    } else if (c === "$" && text[i + 1] === "'") {
      i += 2;
      while (i < text.length && text[i] !== "'") {
        if (text[i] === "\\" && i + 1 < text.length) {
          const n = text[i + 1];
          if (n === "x" || n === "u") {
            const len = n === "x" ? 2 : 4;
            const hex = text.slice(i + 2, i + 2 + len);
            cur += String.fromCharCode(parseInt(hex, 16));
            i += 2 + len;
          } else {
            cur += ansi[n] ?? n;
            i += 2;
          }
        } else cur += text[i++];
      }
      has = true;
      i++;
    } else if (c === '"') {
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\" && i + 1 < text.length && '"\\$`'.includes(text[i + 1])) {
          cur += text[i + 1];
          i += 2;
        } else cur += text[i++];
      }
      has = true;
      i++;
    } else if (c === "\\" && i + 1 < text.length) {
      cur += text[i + 1];
      has = true;
      i += 2;
    } else {
      cur += c;
      has = true;
      i++;
    }
  }
  if (has) out.push(cur);
  return out;
}

/** Opções do curl que recebem um valor e não interessam ao import. */
const CURL_SKIP_WITH_ARG = new Set([
  "-o", "--output", "-m", "--max-time", "--connect-timeout", "-x", "--proxy", "--retry", "-w", "--write-out",
  "-c", "--cookie-jar", "--cacert", "--cert", "-E", "--key", "-r", "--range", "-T", "--upload-file", "-K", "--config",
  "--resolve", "--interface", "-U", "--proxy-user", "--limit-rate", "-y", "-Y", "-z", "--time-cond", "--max-redirs",
]);

export function parseCurl(command: string): ImportedRequest {
  const args = shellSplit(command.trim());
  if (!args.length || args[0].toLowerCase() !== "curl") throw new ImportError("parse", "Not a curl command");
  let method: Method | null = null;
  let url = "";
  let getMode = false;
  const headers: KV[] = [];
  const data: string[] = [];
  const urlencoded: KV[] = [];
  const multipart: KV[] = [];
  let bodyFile = "";
  let json = false;
  let auth: Auth = { ...NO_AUTH };

  // Opções curtas com valor colado: -XPOST, -H'...', -dfoo
  const SHORT_WITH_ARG = "XHduFAbe";
  for (let i = 1; i < args.length; i++) {
    let a = args[i];
    let value: string | undefined;
    if (/^-[A-Za-z]/.test(a) && !a.startsWith("--") && a.length > 2 && SHORT_WITH_ARG.includes(a[1])) {
      value = a.slice(2);
      a = a.slice(0, 2);
    } else if (a.startsWith("--") && a.includes("=")) {
      const eq = a.indexOf("=");
      value = a.slice(eq + 1);
      a = a.slice(0, eq);
    }
    const next = () => value ?? args[++i] ?? "";
    switch (a) {
      case "-X":
      case "--request":
        method = toMethod(next()) ?? method;
        break;
      case "-H":
      case "--header": {
        const h = next();
        const c = h.indexOf(":");
        if (c > 0) headers.push(kv(h.slice(0, c).trim(), h.slice(c + 1).trim()));
        break;
      }
      case "-d":
      case "--data":
      case "--data-raw":
      case "--data-ascii":
      case "--data-binary": {
        const d = next();
        if (a === "--data-binary" && d.startsWith("@")) bodyFile = d.slice(1);
        else data.push(d);
        break;
      }
      case "--json":
        json = true;
        data.push(next());
        break;
      case "--data-urlencode": {
        const d = next();
        const eq = d.indexOf("=");
        if (eq > 0) urlencoded.push(kv(d.slice(0, eq), d.slice(eq + 1)));
        else urlencoded.push(kv(eq === 0 ? d.slice(1) : d, ""));
        break;
      }
      case "-F":
      case "--form":
      case "--form-string": {
        const f = next();
        const eq = f.indexOf("=");
        if (eq <= 0) break;
        const key = f.slice(0, eq);
        const val = f.slice(eq + 1);
        if (a !== "--form-string" && val.startsWith("@"))
          multipart.push({ ...kv(key, val.slice(1).split(";")[0]), type: "file" });
        else if (a !== "--form-string" && val.startsWith("<")) multipart.push({ ...kv(key, val.slice(1).split(";")[0]), type: "file" });
        else multipart.push(kv(key, a === "--form-string" ? val : val.split(";type=")[0]));
        break;
      }
      case "-u":
      case "--user": {
        const u = next();
        const c = u.indexOf(":");
        auth = { ...NO_AUTH, type: "basic", username: c === -1 ? u : u.slice(0, c), password: c === -1 ? "" : u.slice(c + 1) };
        break;
      }
      case "-A":
      case "--user-agent":
        headers.push(kv("User-Agent", next()));
        break;
      case "-e":
      case "--referer":
        headers.push(kv("Referer", next()));
        break;
      case "-b":
      case "--cookie": {
        const c = next();
        if (c.includes("=")) headers.push(kv("Cookie", c));
        break;
      }
      case "--url":
        url = next();
        break;
      case "-G":
      case "--get":
        getMode = true;
        break;
      case "-I":
      case "--head":
        method = "HEAD";
        break;
      default:
        if (CURL_SKIP_WITH_ARG.has(a)) {
          if (value === undefined) i++;
        } else if (!a.startsWith("-") && !url) url = a;
    }
  }
  if (!url) throw new ImportError("parse", "No URL in curl command");
  if (!/^[a-z][\w+.-]*:\/\//i.test(url) && !url.startsWith("{{")) url = `http://${url}`;

  const split = splitUrl(url);
  const req = blankRequest({ url: split.url, params: split.params, headers, auth, bodyType: "none" });
  const contentType = headers.find((h) => h.key.toLowerCase() === "content-type")?.value ?? "";

  if (getMode) {
    req.params.push(...data.flatMap(parseForm), ...urlencoded);
  } else if (multipart.length) {
    req.bodyType = "multipart";
    req.multipart = multipart;
  } else if (bodyFile) {
    req.bodyType = "binary";
    req.bodyFile = bodyFile;
  } else if (urlencoded.length && !data.length) {
    req.bodyType = "form";
    req.form = urlencoded;
  } else if (data.length || urlencoded.length) {
    const text = [...data, ...urlencoded.map((f) => `${encodeURIComponent(f.key)}=${encodeURIComponent(f.value)}`)].join("&");
    // `-d` sem Content-Type: o curl envia como x-www-form-urlencoded, mas JSON válido quase
    // sempre é um esquecimento do cabeçalho — vira corpo JSON.
    let type: BodyType = json ? "json" : contentType ? bodyTypeFor(contentType, text) : bodyTypeFor("", text) === "json" ? "json" : "form";
    if (type === "multipart") type = "text";
    req.bodyType = type;
    if (type === "form") req.form = parseForm(text);
    else req.body = text;
  }
  const hasData = !getMode && req.bodyType !== "none";
  req.method = method ?? (hasData ? "POST" : "GET");
  req.name = `${req.method} ${hostPath(req.url)}`;
  return finish(req);
}

function hostPath(url: string) {
  const m = /^[a-z][\w+.-]*:\/\/([^/?#]*)([^?#]*)/i.exec(url);
  const path = m ? m[2] || "/" : url;
  return path.length > 48 ? `…${path.slice(-47)}` : path;
}

/** Vários comandos cURL colados juntos (um por bloco que começa com "curl"). */
function parseCurls(text: string): ImportResult {
  const chunks = text
    .split(/\n(?=\s*curl[\s^])/i)
    .map((c) => c.trim())
    .filter(Boolean);
  const requests = chunks.map(parseCurl);
  return { format: "curl", collections: [{ name: "cURL", requests }], variables: [] };
}

// ───────────────────────────── Postman ─────────────────────────────

function postmanKV(rows: unknown): KV[] {
  return arr(rows)
    .filter(isObj)
    .map((r) => ({ ...kv(str(r.key), str(r.value), postmanText(r.description)), enabled: r.disabled !== true }));
}

const postmanText = (d: unknown) => (isObj(d) ? str(d.content) : str(d));

function postmanAuth(a: unknown): Auth | null {
  if (!isObj(a)) return null;
  const type = str(a.type);
  // v2.1: [{ key, value }]; v2.0: { token: "..." }
  const field = (name: string) => {
    const v = a[type];
    if (Array.isArray(v)) return str(v.filter(isObj).find((x) => x.key === name)?.value);
    return isObj(v) ? str(v[name]) : "";
  };
  if (type === "bearer") return { ...NO_AUTH, type: "bearer", token: field("token") };
  if (type === "basic") return { ...NO_AUTH, type: "basic", username: field("username"), password: field("password") };
  if (type === "noauth") return { ...NO_AUTH };
  return null;
}

function postmanRequest(item: Obj, inherited: Auth | null): ImportedRequest | null {
  const r = item.request;
  const reqObj: Obj = typeof r === "string" ? { url: r, method: "GET" } : isObj(r) ? r : {};
  const method = toMethod(reqObj.method ?? "GET");
  if (!method) return null;
  let url = "";
  let params: KV[] = [];
  const u = reqObj.url;
  if (typeof u === "string") ({ url, params } = splitUrl(u));
  else if (isObj(u)) {
    const raw = str(u.raw);
    const split = splitUrl(raw);
    url = split.url;
    params = Array.isArray(u.query) ? postmanKV(u.query) : split.params;
  }
  const headers = postmanKV(reqObj.header);
  const req = blankRequest({
    name: str(item.name) || `${method} ${hostPath(url)}`,
    description: postmanText(reqObj.description ?? item.description),
    method,
    url,
    params,
    headers,
    bodyType: "none",
    auth: postmanAuth(reqObj.auth) ?? inherited ?? { ...NO_AUTH },
  });
  const body = reqObj.body;
  if (isObj(body) && body.disabled !== true) {
    const contentType = headers.find((h) => h.key.toLowerCase() === "content-type")?.value ?? "";
    switch (str(body.mode)) {
      case "raw": {
        const text = str(body.raw);
        const lang = isObj(body.options) && isObj(body.options.raw) ? str(body.options.raw.language) : "";
        req.body = text;
        req.bodyType = lang === "json" ? "json" : lang === "xml" ? "xml" : lang ? "text" : bodyTypeFor(contentType, text);
        if (req.bodyType === "form") {
          req.form = parseForm(text);
        } else if (req.bodyType === "multipart") req.bodyType = "text";
        break;
      }
      case "urlencoded":
        req.bodyType = "form";
        req.form = postmanKV(body.urlencoded);
        break;
      case "formdata":
        req.bodyType = "multipart";
        req.multipart = arr(body.formdata)
          .filter(isObj)
          .map((f) => {
            const file = str(f.type) === "file";
            const src = Array.isArray(f.src) ? str(f.src[0]) : str(f.src);
            return { ...kv(str(f.key), file ? src : str(f.value), postmanText(f.description)), enabled: f.disabled !== true, ...(file ? { type: "file" as const } : {}) };
          });
        break;
      case "file":
        req.bodyType = "binary";
        req.bodyFile = isObj(body.file) ? str(body.file.src) : "";
        break;
      case "graphql": {
        const g = isObj(body.graphql) ? body.graphql : {};
        let variables: unknown = undefined;
        try {
          variables = g.variables ? JSON.parse(str(g.variables)) : undefined;
        } catch {
          variables = undefined;
        }
        req.bodyType = "json";
        req.body = JSON.stringify({ query: str(g.query), ...(variables ? { variables } : {}) }, null, 2);
        break;
      }
    }
  }
  return finish(req);
}

function parsePostman(doc: Obj): ImportResult {
  const info = isObj(doc.info) ? doc.info : {};
  const root = str(info.name) || "Postman";
  const collections: ImportResult["collections"] = [];
  const walk = (items: unknown, path: string, auth: Auth | null) => {
    const own: ImportedRequest[] = [];
    const folders: [Obj, string, Auth | null][] = [];
    for (const it of arr(items).filter(isObj)) {
      if (Array.isArray(it.item)) folders.push([it, `${path} / ${str(it.name) || "Folder"}`, postmanAuth(it.auth) ?? auth]);
      else {
        const r = postmanRequest(it, auth);
        if (r) own.push(r);
      }
    }
    if (own.length) collections.push({ name: path, requests: own });
    for (const [f, p, a] of folders) walk(f.item, p, a);
  };
  walk(doc.item, root, postmanAuth(doc.auth));
  const variables = arr(doc.variable)
    .filter(isObj)
    .filter((v) => str(v.key))
    .map((v) => ({ key: str(v.key), value: str(v.value), description: postmanText(v.description) }));
  return { format: "postman", collections, variables };
}

// ───────────────────────────── Insomnia ─────────────────────────────

/** `{{ _.base_url }}` (Insomnia) → `{{base_url}}`. */
const insomniaVars = (s: string) => s.replace(/\{\{\s*_\.([\w.-]+)\s*\}\}/g, "{{$1}}");

function parseInsomnia(doc: Obj): ImportResult {
  const resources = arr(doc.resources).filter(isObj);
  const byId = new Map(resources.map((r) => [str(r._id), r]));
  const pathOf = (parentId: string): string => {
    const names: string[] = [];
    let cur = byId.get(parentId);
    let guard = 0;
    while (cur && guard++ < 50) {
      names.unshift(str(cur.name) || (cur._type === "workspace" ? "Insomnia" : "Folder"));
      if (cur._type === "workspace") break;
      cur = byId.get(str(cur.parentId));
    }
    return names.join(" / ") || "Insomnia";
  };
  const groups = new Map<string, ImportedRequest[]>();
  for (const r of resources.filter((x) => x._type === "request")) {
    const method = toMethod(r.method);
    if (!method) continue;
    const kvRows = (rows: unknown) =>
      arr(rows)
        .filter(isObj)
        .map((h) => ({ ...kv(insomniaVars(str(h.name)), insomniaVars(str(h.value)), str(h.description)), enabled: h.disabled !== true }));
    const split = splitUrl(insomniaVars(str(r.url)));
    const a = isObj(r.authentication) ? r.authentication : {};
    const auth: Auth =
      a.disabled === true
        ? { ...NO_AUTH }
        : a.type === "bearer"
          ? { ...NO_AUTH, type: "bearer", token: insomniaVars(str(a.token)) }
          : a.type === "basic"
            ? { ...NO_AUTH, type: "basic", username: insomniaVars(str(a.username)), password: insomniaVars(str(a.password)) }
            : { ...NO_AUTH };
    const req = blankRequest({
      name: str(r.name) || `${method} ${hostPath(split.url)}`,
      description: str(r.description),
      method,
      url: split.url,
      params: [...split.params, ...kvRows(r.parameters)],
      headers: kvRows(r.headers),
      bodyType: "none",
      auth,
    });
    const b = isObj(r.body) ? r.body : {};
    const mime = str(b.mimeType);
    if (mime === "application/x-www-form-urlencoded") {
      req.bodyType = "form";
      req.form = kvRows(b.params);
    } else if (mime === "multipart/form-data") {
      req.bodyType = "multipart";
      req.multipart = arr(b.params)
        .filter(isObj)
        .map((p) =>
          p.type === "file"
            ? { ...kv(str(p.name), str(p.fileName)), enabled: p.disabled !== true, type: "file" as const }
            : { ...kv(insomniaVars(str(p.name)), insomniaVars(str(p.value))), enabled: p.disabled !== true },
        );
    } else if (str(b.fileName)) {
      req.bodyType = "binary";
      req.bodyFile = str(b.fileName);
    } else if (str(b.text)) {
      req.body = insomniaVars(str(b.text));
      req.bodyType = mime === "application/graphql" ? "json" : bodyTypeFor(mime, req.body);
      if (req.bodyType === "form" || req.bodyType === "multipart") req.bodyType = "text";
    }
    const path = pathOf(str(r.parentId));
    groups.set(path, [...(groups.get(path) ?? []), finish(req)]);
  }
  // Variáveis do ambiente base de cada workspace.
  const variables: ImportResult["variables"] = [];
  const workspaces = new Set(resources.filter((r) => r._type === "workspace").map((r) => str(r._id)));
  for (const env of resources.filter((r) => r._type === "environment" && workspaces.has(str(r.parentId)))) {
    if (!isObj(env.data)) continue;
    for (const [key, value] of Object.entries(env.data))
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
        variables.push({ key, value: String(value), description: "" });
  }
  return { format: "insomnia", collections: [...groups].map(([name, requests]) => ({ name, requests })), variables };
}

// ───────────────────────────── OpenAPI / Swagger ─────────────────────────────

function parseOpenApi(doc: Obj): ImportResult {
  const swagger = !!doc.swagger;
  const info = isObj(doc.info) ? doc.info : {};
  const title = str(info.title) || "API";

  const resolve = (v: unknown, depth = 0): unknown => {
    if (!isObj(v) || typeof v.$ref !== "string" || depth > 20) return v;
    const ref = v.$ref;
    if (!ref.startsWith("#/")) return {};
    let cur: unknown = doc;
    for (const part of ref.slice(2).split("/")) {
      const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
      cur = isObj(cur) ? cur[key] : undefined;
    }
    return resolve(cur, depth + 1);
  };

  /** Exemplo a partir de um schema JSON (profundidade limitada, sem ciclos). */
  const sample = (schemaIn: unknown, depth = 0, seen = new Set<unknown>()): unknown => {
    const schema = resolve(schemaIn);
    if (!isObj(schema) || depth > 8 || seen.has(schema)) return null;
    if (schema.example !== undefined) return schema.example;
    if (schema.default !== undefined) return schema.default;
    if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
    const next = new Set(seen).add(schema);
    if (Array.isArray(schema.allOf)) {
      return schema.allOf.reduce<Obj>((acc, s) => {
        const part = sample(s, depth + 1, next);
        return isObj(part) ? { ...acc, ...part } : acc;
      }, {});
    }
    const alt = arr(schema.oneOf)[0] ?? arr(schema.anyOf)[0];
    if (alt) return sample(alt, depth + 1, next);
    const type = Array.isArray(schema.type) ? str(schema.type.find((t) => t !== "null")) : str(schema.type);
    if (type === "object" || isObj(schema.properties)) {
      const out: Obj = {};
      for (const [k, v] of Object.entries(isObj(schema.properties) ? schema.properties : {})) {
        const prop = resolve(v);
        if (isObj(prop) && prop.readOnly === true) continue;
        out[k] = sample(prop, depth + 1, next);
      }
      return out;
    }
    if (type === "array") return [sample(schema.items, depth + 1, next)];
    if (type === "integer" || type === "number") return 0;
    if (type === "boolean") return true;
    if (type === "string") {
      const fmt = str(schema.format);
      if (fmt === "date-time") return "2024-01-01T00:00:00Z";
      if (fmt === "date") return "2024-01-01";
      if (fmt === "email") return "user@example.com";
      if (fmt === "uuid") return "00000000-0000-0000-0000-000000000000";
      return "string";
    }
    return null;
  };

  const scalar = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

  // URL base
  let base = "";
  if (swagger) {
    const scheme = str(arr(doc.schemes)[0], "https");
    base = doc.host ? `${scheme}://${str(doc.host)}${str(doc.basePath)}` : str(doc.basePath);
  } else {
    const server = arr(doc.servers).filter(isObj)[0];
    if (server) {
      base = str(server.url);
      const vars = isObj(server.variables) ? server.variables : {};
      base = base.replace(/\{([^}]+)\}/g, (m, name) => {
        const v = vars[name];
        return isObj(v) && v.default !== undefined ? str(v.default) : m;
      });
    }
  }
  base = base.replace(/\/+$/, "");

  // Segurança → auth / cabeçalhos com variáveis
  const schemes: Obj = swagger
    ? isObj(doc.securityDefinitions)
      ? doc.securityDefinitions
      : {}
    : isObj(doc.components) && isObj(doc.components.securitySchemes)
      ? doc.components.securitySchemes
      : {};
  const usedVars = new Map<string, string>(); // nome → descrição
  const applySecurity = (req: ImportedRequest, security: unknown) => {
    for (const reqt of arr(security).filter(isObj)) {
      for (const name of Object.keys(reqt)) {
        const s = resolve(schemes[name]);
        if (!isObj(s)) continue;
        const type = str(s.type);
        const scheme = str(s.scheme).toLowerCase();
        if ((type === "http" && scheme === "bearer") || type === "oauth2" || type === "openIdConnect") {
          req.auth = { ...NO_AUTH, type: "bearer", token: "{{token}}" };
          usedVars.set("token", "Bearer token");
        } else if ((type === "http" && scheme === "basic") || type === "basic") {
          req.auth = { ...NO_AUTH, type: "basic", username: "{{username}}", password: "{{password}}" };
          usedVars.set("username", "");
          usedVars.set("password", "");
        } else if (type === "apiKey") {
          const varName = "api_key";
          usedVars.set(varName, str(s.name));
          if (s.in === "header") req.headers.push(kv(str(s.name), `{{${varName}}}`));
          else if (s.in === "query") req.params.push(kv(str(s.name), `{{${varName}}}`));
        }
      }
      return; // primeira alternativa de segurança basta
    }
  };

  const groups = new Map<string, ImportedRequest[]>();
  const paths = isObj(doc.paths) ? doc.paths : {};
  for (const [path, itemIn] of Object.entries(paths)) {
    const item = resolve(itemIn);
    if (!isObj(item)) continue;
    const shared = arr(item.parameters);
    for (const [m, opIn] of Object.entries(item)) {
      const method = toMethod(m);
      if (!method || !isObj(opIn)) continue;
      const op = opIn;
      const url = `{{base_url}}${path.replace(/\{([^}]+)\}/g, "{{$1}}")}`;
      const req = blankRequest({
        name: str(op.summary) || str(op.operationId) || `${method} ${path}`,
        description: str(op.description),
        method,
        url,
        bodyType: "none",
      });

      // Parâmetros da operação sobrescrevem os do caminho (mesmo nome + local).
      const params = new Map<string, Obj>();
      for (const p of [...shared, ...arr(op.parameters)].map((x) => resolve(x)).filter(isObj))
        params.set(`${str(p.in)}:${str(p.name)}`, p);
      const formFields: KV[] = [];
      let hasFile = false;
      for (const p of params.values()) {
        const value = scalar(p.example ?? sample(p.schema ?? p) ?? "");
        const row = { ...kv(str(p.name), value), enabled: p.required === true, description: str(p.description) };
        if (p.in === "query") req.params.push(row);
        else if (p.in === "header") req.headers.push({ ...row, enabled: true });
        else if (p.in === "body") {
          req.bodyType = "json";
          req.body = JSON.stringify(sample(p.schema), null, 2);
        } else if (p.in === "formData") {
          const file = p.type === "file";
          hasFile ||= file;
          formFields.push({ ...row, enabled: true, value: file ? "" : row.value, ...(file ? { type: "file" as const } : {}) });
        }
      }
      if (formFields.length) {
        const consumes = arr(op.consumes ?? doc.consumes).map((c) => str(c));
        const multipart = hasFile || consumes.includes("multipart/form-data");
        req.bodyType = multipart ? "multipart" : "form";
        if (multipart) req.multipart = formFields;
        else req.form = formFields.map(({ type: _t, ...f }) => f);
      }

      // OpenAPI 3: requestBody
      const rb = resolve(op.requestBody);
      if (isObj(rb) && isObj(rb.content)) {
        const content = rb.content;
        const types = Object.keys(content);
        const pick =
          types.find((t) => /json/i.test(t)) ??
          types.find((t) => t === "application/x-www-form-urlencoded") ??
          types.find((t) => t === "multipart/form-data") ??
          types[0];
        const media = isObj(content[pick]) ? (content[pick] as Obj) : {};
        const firstExample = isObj(media.examples) ? resolve(Object.values(media.examples)[0]) : undefined;
        const example = media.example ?? (isObj(firstExample) ? firstExample.value : undefined) ?? sample(media.schema);
        if (/json/i.test(pick)) {
          req.bodyType = "json";
          req.body = JSON.stringify(example, null, 2);
        } else if (pick === "application/x-www-form-urlencoded" || pick === "multipart/form-data") {
          const schema = resolve(media.schema);
          const props = isObj(schema) && isObj(schema.properties) ? schema.properties : {};
          const fields = Object.entries(props).map(([k, v]) => {
            const prop = resolve(v);
            const file = isObj(prop) && (prop.format === "binary" || prop.format === "base64");
            return { ...kv(k, file ? "" : scalar(sample(prop))), ...(file ? { type: "file" as const } : {}) };
          });
          if (pick === "multipart/form-data") {
            req.bodyType = "multipart";
            req.multipart = fields;
          } else {
            req.bodyType = "form";
            req.form = fields.map(({ type: _t, ...f }) => f);
          }
        } else if (/xml/i.test(pick)) {
          req.bodyType = "xml";
          req.body = typeof example === "string" ? example : "";
        } else if (pick === "application/octet-stream") {
          req.bodyType = "binary";
        } else {
          req.bodyType = "text";
          req.body = typeof example === "string" ? example : scalar(example);
        }
      }

      applySecurity(req, op.security ?? doc.security);
      const tag = str(arr(op.tags)[0]);
      const group = tag ? `${title} / ${tag}` : title;
      groups.set(group, [...(groups.get(group) ?? []), req]);
    }
  }

  const variables: ImportResult["variables"] = [{ key: "base_url", value: base, description: `${title} base URL` }];
  for (const [key, description] of usedVars) variables.push({ key, value: "", description });
  return {
    format: swagger ? "swagger" : "openapi",
    collections: [...groups].map(([name, requests]) => ({ name, requests })),
    variables,
  };
}

// ───────────────────────────── ReqLab ─────────────────────────────

function parseReqlab(text: string, name: string): ImportResult {
  const { collections, requests } = parseFiles([{ name, content: text }], "");
  return {
    format: "reqlab",
    collections: collections.map((c) => ({
      name: c.name,
      requests: requests.filter((r) => r.collectionId === c.id).map(({ id: _id, collectionId: _c, ...r }) => r),
    })),
    variables: [],
  };
}

// ───────────────────────────── Detecção ─────────────────────────────

/** Detecta o formato do texto e converte. `fileName` só ajuda a nomear coleções. */
export async function importText(text: string, fileName = "import.json"): Promise<ImportResult> {
  const trimmed = text.replace(/^﻿/, "").trim();
  if (!trimmed) throw new ImportError("empty");
  let result: ImportResult;
  if (/^curl[\s^]/i.test(trimmed)) {
    result = parseCurls(trimmed);
  } else {
    let doc: unknown;
    try {
      doc = JSON.parse(trimmed);
    } catch (jsonErr) {
      try {
        const { parse } = await import("yaml");
        doc = parse(trimmed, { maxAliasCount: 1000 });
      } catch {
        throw new ImportError("parse", (jsonErr as Error).message);
      }
    }
    if (!isObj(doc)) throw new ImportError("unknown");
    if (typeof doc.openapi === "string" || typeof doc.swagger === "string") result = parseOpenApi(doc);
    else if (isObj(doc.info) && Array.isArray(doc.item)) result = parsePostman(doc);
    else if (doc._type === "export" && Array.isArray(doc.resources)) result = parseInsomnia(doc);
    else if (typeof doc.reqlab === "number") result = parseReqlab(trimmed, fileName);
    else throw new ImportError("unknown");
  }
  result.collections = result.collections.filter((c) => c.requests.length);
  if (!result.collections.length) throw new ImportError("empty");
  return result;
}
