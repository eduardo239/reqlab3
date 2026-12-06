import type { Auth, Collection, Environment, KV, Method, RequestItem } from "../types";
import type { Language } from "../i18n";
import { isVarRef, sanitizeAuth, sanitizeHeaders, slug } from "./workspaceFiles";
import { prettyJson } from "./util";
import { CONTENT_TYPES, curlBodyArgs, hasBody } from "./http";
import logoMark from "../assets/logo-mark.png?inline";

// Documentação de um workspace, gerada a partir das requisições SALVAS (sem data: o conteúdo
// só muda quando as requisições mudam, então o Git não vê diferenças à toa):
//   - modelo (DocModel) usado pela página "Documentação" do app;
//   - arquivos para a pasta `doc/` do workspace: Markdown com hierarquia + um index.html navegável.
// Segredos literais (tokens, senhas, cabeçalhos de autenticação) nunca entram — só {{variáveis}}.

export interface DocRequest {
  id: string;
  anchor: string;
  file: string; // caminho relativo dentro de doc/
  method: Method;
  name: string;
  description: string;
  url: string;
  params: KV[];
  headers: KV[];
  auth: Auth;
  body: string | null;
  bodyLang: "json" | "text";
  curl: string;
}

export interface DocCollection {
  id: string;
  name: string;
  anchor: string;
  dir: string;
  requests: DocRequest[];
}

export interface DocVariable {
  name: string;
  description: string;
  /** Valor por ambiente; `null` = segredo (não exibido). */
  values: { env: string; value: string | null }[];
}

export interface DocModel {
  workspace: string;
  collections: DocCollection[];
  variables: DocVariable[];
  requestCount: number;
}

const SECRET_VAR = /token|secret|pass|pwd|key|auth|cookie|session|credential/i;
/** Corpo como texto para exibir: o próprio texto, ou os campos de formulário um por linha. */
function bodyText(r: RequestItem): string | null {
  if (!hasBody(r)) return null;
  const rows = (kvs: KV[]) => kvs.filter((f) => f.enabled && f.key);
  switch (r.bodyType) {
    case "form":
      return rows(r.form).map((f) => `${f.key}=${f.value}`).join("\n");
    case "multipart":
      return rows(r.multipart).map((f) => `${f.key}: ${f.type === "file" ? `@${f.value}` : f.value}`).join("\n");
    case "binary":
      return `@${r.bodyFile}`;
    default:
      return r.body;
  }
}

function docCurl(r: RequestItem) {
  const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  const qs = r.params
    .filter((p) => p.enabled && p.key)
    .map((p) => `${p.key}=${p.value}`)
    .join("&");
  const url = qs ? r.url + (r.url.includes("?") ? "&" : "?") + qs : r.url;
  const parts = [`curl -X ${r.method} ${q(url)}`];
  const headers = r.headers.filter((h) => h.enabled && h.key);
  const has = (n: string) => headers.some((h) => h.key.toLowerCase() === n);
  for (const h of headers) parts.push(`  -H ${q(`${h.key}: ${h.value || "<value>"}`)}`);
  if (r.auth.type === "bearer" && !has("authorization")) parts.push(`  -H ${q(`Authorization: Bearer ${r.auth.token || "<token>"}`)}`);
  if (r.auth.type === "basic" && !has("authorization"))
    parts.push(`  -u ${q(`${r.auth.username || "<user>"}:${r.auth.password || "<password>"}`)}`);
  const contentType = CONTENT_TYPES[r.bodyType];
  if (contentType && hasBody(r) && !has("content-type")) parts.push(`  -H ${q(`Content-Type: ${contentType}`)}`);
  for (const arg of curlBodyArgs(r)) parts.push(`  ${arg}`);
  return parts.join(" \\\n");
}

export function buildDocModel(
  workspace: string,
  collections: Collection[],
  requests: RequestItem[],
  environments: Environment[],
  workspaceId: string,
): DocModel {
  const usedDirs = new Set<string>();
  const used = new Set<string>(); // variáveis referenciadas
  const scan = (s: string) => {
    for (const m of s.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) used.add(m[1]);
  };

  const cols: DocCollection[] = collections
    .filter((c) => c.workspaceId === workspaceId)
    .map((c) => {
      let dir = slug(c.name);
      if (usedDirs.has(dir)) dir = `${dir}-${slug(c.id).slice(0, 6)}`;
      usedDirs.add(dir);
      const items = requests.filter((r) => r.collectionId === c.id);
      const usedFiles = new Set<string>();
      const docs = items.map((r, i): DocRequest => {
        let base = `${String(i + 1).padStart(2, "0")}-${slug(r.name)}`;
        if (usedFiles.has(base)) base = `${base}-${slug(r.id).slice(0, 6)}`;
        usedFiles.add(base);
        const headers = sanitizeHeaders(r.headers);
        const auth = sanitizeAuth(r.auth);
        const rawBody = bodyText(r);
        const pretty = rawBody && r.bodyType === "json" ? prettyJson(rawBody) : null;
        const body = pretty ?? rawBody;
        [r.url, body ?? "", auth.token, auth.username, auth.password].forEach(scan);
        [...r.params, ...headers].filter((x) => x.enabled).forEach((x) => (scan(x.key), scan(x.value)));
        const doc = { method: r.method, url: r.url, params: r.params, headers, auth, body };
        // No cURL o JSON vai compactado, numa linha só.
        const curlReq = { ...r, headers, auth, body: pretty ? JSON.stringify(JSON.parse(rawBody!)) : r.body };
        return {
          id: r.id,
          anchor: `${dir}--${base}`,
          file: `${dir}/${base}.md`,
          name: r.name,
          description: r.description,
          bodyLang: pretty ? "json" : "text",
          curl: docCurl(curlReq),
          ...doc,
        };
      });
      return { id: c.id, name: c.name, anchor: dir, dir, requests: docs };
    });

  const variables: DocVariable[] = [...used].sort().map((name) => {
    const defs = environments
      .map((e) => ({ env: e.name, kv: e.variables.find((v) => v.key === name) }))
      .filter((d) => d.kv);
    const secret = SECRET_VAR.test(name) || defs.some((d) => d.kv!.secret);
    return {
      name,
      description: defs.find((d) => d.kv!.description)?.kv!.description ?? "",
      values: defs.map((d) => ({ env: d.env, value: secret || !d.kv!.value || isVarRef(d.kv!.value) ? null : d.kv!.value })),
    };
  });

  return {
    workspace,
    collections: cols,
    variables,
    requestCount: cols.reduce((n, c) => n + c.requests.length, 0),
  };
}

// ---------------------------------------------------------------------------
// Textos da documentação gerada (segue o idioma do app)

const DOC_TEXT = {
  en: {
    title: "API documentation",
    generated: "Generated by ReqLab from the saved requests of this workspace.",
    savedOnly: "Secrets are omitted — use environment variables.",
    collections: "Collections",
    requests: "Requests",
    variables: "Environment variables",
    variable: "Variable",
    description: "Description",
    secret: "secret — not included",
    notSet: "not set",
    request: "Request",
    method: "Method",
    url: "URL",
    params: "Query parameters",
    headers: "Headers",
    key: "Key",
    value: "Value",
    active: "Active",
    yes: "yes",
    no: "no",
    auth: "Authorization",
    authNone: "None",
    authBearer: "Bearer token",
    authBasic: "Basic auth",
    token: "Token",
    username: "Username",
    password: "Password",
    hidden: "(hidden)",
    body: "Body",
    example: "Example (cURL)",
    noRequests: "No requests in this collection.",
    noDescription: "No description.",
    back: "Back to index",
    search: "Search…",
    empty: "This workspace has no saved requests yet.",
  },
  pt: {
    title: "Documentação da API",
    generated: "Gerada pelo ReqLab a partir das requisições salvas deste workspace.",
    savedOnly: "Segredos ficam de fora — use variáveis de ambiente.",
    collections: "Coleções",
    requests: "Requisições",
    variables: "Variáveis de ambiente",
    variable: "Variável",
    description: "Descrição",
    secret: "segredo — não incluído",
    notSet: "não definida",
    request: "Requisição",
    method: "Método",
    url: "URL",
    params: "Parâmetros de query",
    headers: "Cabeçalhos",
    key: "Chave",
    value: "Valor",
    active: "Ativo",
    yes: "sim",
    no: "não",
    auth: "Autorização",
    authNone: "Nenhuma",
    authBearer: "Bearer token",
    authBasic: "Basic auth",
    token: "Token",
    username: "Usuário",
    password: "Senha",
    hidden: "(oculto)",
    body: "Corpo",
    example: "Exemplo (cURL)",
    noRequests: "Nenhuma requisição nesta coleção.",
    noDescription: "Sem descrição.",
    back: "Voltar ao índice",
    search: "Buscar…",
    empty: "Este workspace ainda não tem requisições salvas.",
  },
  es: {
    title: "Documentación de la API",
    generated: "Generada por ReqLab a partir de las solicitudes guardadas de este workspace.",
    savedOnly: "Los secretos se omiten: usa variables de entorno.",
    collections: "Colecciones",
    requests: "Solicitudes",
    variables: "Variables de entorno",
    variable: "Variable",
    description: "Descripción",
    secret: "secreto — no incluido",
    notSet: "no definida",
    request: "Solicitud",
    method: "Método",
    url: "URL",
    params: "Parámetros de query",
    headers: "Encabezados",
    key: "Clave",
    value: "Valor",
    active: "Activo",
    yes: "sí",
    no: "no",
    auth: "Autorización",
    authNone: "Ninguna",
    authBearer: "Bearer token",
    authBasic: "Basic auth",
    token: "Token",
    username: "Usuario",
    password: "Contraseña",
    hidden: "(oculto)",
    body: "Cuerpo",
    example: "Ejemplo (cURL)",
    noRequests: "No hay solicitudes en esta colección.",
    noDescription: "Sin descripción.",
    back: "Volver al índice",
    search: "Buscar…",
    empty: "Este workspace aún no tiene solicitudes guardadas.",
  },
} satisfies Record<Language, Record<string, string>>;

export type DocText = (typeof DOC_TEXT)["en"];
export const docText = (lang: Language): DocText => DOC_TEXT[lang] ?? DOC_TEXT.en;

export function authLabel(a: Auth, T: DocText) {
  return a.type === "bearer" ? T.authBearer : a.type === "basic" ? T.authBasic : T.authNone;
}

// ---------------------------------------------------------------------------
// Markdown

/** Bloco de código com cerca maior que qualquer sequência de crases do conteúdo. */
function fence(code: string, lang = "") {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map((m) => m[0].length));
  const f = "`".repeat(longest + 1);
  return `${f}${lang}\n${code}\n${f}`;
}
const cell = (s: string) => (s ? s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>") : "—");
const code = (s: string) => (s ? `\`${s.replace(/`/g, "ˋ")}\`` : "—");
const md = (s: string) => s.replace(/([\\`*_[\]<>#])/g, "\\$1");
const link = (path: string) => path.split("/").map(encodeURIComponent).join("/");

function kvTable(rows: KV[], T: DocText) {
  return [
    `| ${T.key} | ${T.value} | ${T.description} | ${T.active} |`,
    "| --- | --- | --- | :---: |",
    ...rows.map((r) => `| ${code(r.key)} | ${code(r.value)} | ${cell(r.description)} | ${r.enabled ? "✓" : "—"} |`),
  ].join("\n");
}

function requestMarkdown(c: DocCollection, r: DocRequest, T: DocText) {
  const out: string[] = [
    `[← ${T.back}](../README.md) · [${md(c.name)}](README.md)`,
    "",
    `# ${md(r.name)}`,
    "",
    r.description ? r.description : `_${T.noDescription}_`,
    "",
    fence(`${r.method} ${r.url}`, "http"),
    "",
    `| ${T.method} | ${T.url} |`,
    "| --- | --- |",
    `| **${r.method}** | ${code(r.url)} |`,
  ];
  if (r.params.length) out.push("", `## ${T.params}`, "", kvTable(r.params, T));
  if (r.headers.length) out.push("", `## ${T.headers}`, "", kvTable(r.headers, T));
  out.push("", `## ${T.auth}`, "", `**${authLabel(r.auth, T)}**`);
  if (r.auth.type === "bearer") out.push("", `- ${T.token}: ${r.auth.token ? code(r.auth.token) : T.hidden}`);
  if (r.auth.type === "basic")
    out.push("", `- ${T.username}: ${code(r.auth.username)}`, `- ${T.password}: ${r.auth.password ? code(r.auth.password) : T.hidden}`);
  if (r.body) out.push("", `## ${T.body}`, "", fence(r.body, r.bodyLang === "json" ? "json" : ""));
  out.push("", `## ${T.example}`, "", fence(r.curl, "bash"), "");
  return out.join("\n");
}

function collectionMarkdown(c: DocCollection, T: DocText) {
  const out = [`[← ${T.back}](../README.md)`, "", `# ${md(c.name)}`, ""];
  if (!c.requests.length) out.push(`_${T.noRequests}_`, "");
  else {
    out.push(`| ${T.method} | ${T.request} | ${T.url} |`, "| --- | --- | --- |");
    const base = `${c.dir}/`;
    for (const r of c.requests)
      out.push(`| **${r.method}** | [${md(r.name)}](${link(r.file.slice(base.length))}) | ${code(r.url)} |`);
    out.push("");
  }
  return out.join("\n");
}

function indexMarkdown(m: DocModel, T: DocText) {
  const out = [
    `# ${md(m.workspace)} — ${T.title}`,
    "",
    `> ${T.generated} ${T.savedOnly}`,
    "",
    `## ${T.collections}`,
    "",
  ];
  if (!m.collections.length) out.push(`_${T.empty}_`);
  for (const c of m.collections) {
    out.push(`### [${md(c.name)}](${link(c.dir)}/README.md)`, "");
    if (!c.requests.length) out.push(`_${T.noRequests}_`);
    for (const r of c.requests) out.push(`- **${r.method}** [${md(r.name)}](${link(r.file)}) — ${code(r.url)}`);
    out.push("");
  }
  if (m.variables.length) {
    const envs = [...new Set(m.variables.flatMap((v) => v.values.map((x) => x.env)))];
    out.push(`## ${T.variables}`, "", `| ${T.variable} | ${T.description} | ${envs.map(cell).join(" | ")} |`);
    out.push(`| --- | --- |${envs.map(() => " --- |").join("")}`);
    for (const v of m.variables) {
      const vals = envs.map((e) => {
        const x = v.values.find((y) => y.env === e);
        return !x ? T.notSet : x.value === null ? `_${T.secret}_` : code(x.value);
      });
      out.push(`| ${code(`{{${v.name}}}`)} | ${cell(v.description)} | ${vals.join(" | ")} |`);
    }
    out.push("");
  }
  out.push("---", "", "_ReqLab_ · [index.html](index.html)", "");
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// HTML (página única, no visual do app)

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const METHOD_HEX: Record<Method, string> = {
  GET: "#34d399",
  POST: "#fbbf24",
  PUT: "#38bdf8",
  PATCH: "#67e8f9",
  DELETE: "#fb7185",
  HEAD: "#a1a1aa",
  OPTIONS: "#a1a1aa",
};
const shortMethod = (m: Method) => (m === "DELETE" ? "DEL" : m === "OPTIONS" ? "OPT" : m);

function htmlTable(rows: KV[], T: DocText) {
  return `<table><thead><tr><th>${T.key}</th><th>${T.value}</th><th>${T.description}</th><th>${T.active}</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr class="${r.enabled ? "" : "off"}"><td><code>${esc(r.key) || "—"}</code></td><td><code>${esc(r.value) || "—"}</code></td><td>${esc(r.description) || "—"}</td><td>${r.enabled ? T.yes : T.no}</td></tr>`,
    )
    .join("")}</tbody></table>`;
}

function indexHtml(m: DocModel, T: DocText, lang: Language, accent: string) {
  const nav = m.collections
    .map(
      (c) => `<div class="group"><a class="folder" href="#${c.anchor}">${FOLDER_SVG}<span>${esc(c.name)}</span></a>${c.requests
        .map(
          (r) =>
            `<a class="item" href="#${r.anchor}" data-q="${esc(`${r.name} ${r.url} ${r.method}`.toLowerCase())}"><b style="color:${METHOD_HEX[r.method]}">${shortMethod(r.method)}</b><span>${esc(r.name)}</span></a>`,
        )
        .join("")}</div>`,
    )
    .join("");

  const sections = m.collections
    .map((c) => {
      const reqs = c.requests
        .map((r) => {
          const auth =
            r.auth.type === "bearer"
              ? `<dl><dt>${T.token}</dt><dd><code>${esc(r.auth.token) || T.hidden}</code></dd></dl>`
              : r.auth.type === "basic"
                ? `<dl><dt>${T.username}</dt><dd><code>${esc(r.auth.username) || "—"}</code></dd><dt>${T.password}</dt><dd><code>${esc(r.auth.password) || T.hidden}</code></dd></dl>`
                : "";
          return `<article class="req" id="${r.anchor}">
  <div class="crumb">${esc(c.name)}</div>
  <h3>${esc(r.name)}</h3>
  <p class="desc">${r.description ? esc(r.description).replace(/\n/g, "<br>") : `<i>${T.noDescription}</i>`}</p>
  <div class="endpoint"><b style="color:${METHOD_HEX[r.method]}">${r.method}</b><code>${esc(r.url)}</code></div>
  ${r.params.length ? `<h4>${T.params}</h4>${htmlTable(r.params, T)}` : ""}
  ${r.headers.length ? `<h4>${T.headers}</h4>${htmlTable(r.headers, T)}` : ""}
  <h4>${T.auth}</h4><p class="pill">${authLabel(r.auth, T)}</p>${auth}
  ${r.body ? `<h4>${T.body}</h4><pre>${esc(r.body)}</pre>` : ""}
  <h4>${T.example}</h4><pre>${esc(r.curl)}</pre>
</article>`;
        })
        .join("\n");
      return `<section class="col" id="${c.anchor}"><h2>${FOLDER_SVG}${esc(c.name)} <small>${c.requests.length}</small></h2>${reqs || `<p class="muted">${T.noRequests}</p>`}</section>`;
    })
    .join("\n");

  const envs = [...new Set(m.variables.flatMap((v) => v.values.map((x) => x.env)))];
  const vars = m.variables.length
    ? `<section class="col" id="variables"><h2>${T.variables}</h2><table><thead><tr><th>${T.variable}</th><th>${T.description}</th>${envs
        .map((e) => `<th>${esc(e)}</th>`)
        .join("")}</tr></thead><tbody>${m.variables
        .map(
          (v) =>
            `<tr><td><code>{{${esc(v.name)}}}</code></td><td>${esc(v.description) || "—"}</td>${envs
              .map((e) => {
                const x = v.values.find((y) => y.env === e);
                return `<td>${!x ? `<span class="muted">${T.notSet}</span>` : x.value === null ? `<i class="muted">${T.secret}</i>` : `<code>${esc(x.value)}</code>`}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")}</tbody></table></section>`
    : "";

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(m.workspace)} — ${T.title}</title>
<link rel="icon" href="${logoMark}">
<style>
:root{--bg:#0a0e0d;--side:#070a09;--panel:#0e1311;--panel2:#121916;--code:#080c0b;--line:#1c2521;--line2:#29352f;--fg:#e3eae6;--muted:#8d9c95;--dim:#5c6a64;--accent:${accent};--accent-soft:color-mix(in oklab,${accent} 70%,white)}
*{box-sizing:border-box}html,body{margin:0;height:100%}
body{background:var(--bg);color:var(--fg);font:14px/1.55 "Geist","Segoe UI",system-ui,sans-serif;display:flex}
code,pre{font-family:"Geist Mono","Cascadia Code",Consolas,monospace;font-size:12.5px}
a{color:inherit;text-decoration:none}
aside{width:270px;flex-shrink:0;background:var(--side);border-right:1px solid var(--line);display:flex;flex-direction:column;height:100vh;position:sticky;top:0}
.brand{display:flex;align-items:center;gap:10px;padding:20px}.brand img{height:34px}.brand b{font-size:21px;letter-spacing:-.02em}
.ws{margin:0 16px 12px;padding:9px 12px;border:1px solid var(--line);border-radius:10px;background:var(--panel);font-weight:500;font-size:13px}
.search{margin:0 16px 10px;padding:8px 10px;border-radius:8px;border:1px solid var(--line2);background:var(--panel2);color:var(--fg);outline:none;font:inherit;font-size:13px}
.search:focus{border-color:color-mix(in srgb,var(--accent) 60%,transparent)}
nav{overflow-y:auto;padding:4px 12px 16px;flex:1}
.label{font-size:11px;letter-spacing:.14em;color:var(--muted);padding:12px 8px 6px;text-transform:uppercase}
.folder{display:flex;align-items:center;gap:8px;padding:7px 8px;border-radius:7px;font-weight:500}
.folder svg,h2 svg{width:16px;height:16px;color:var(--muted);flex-shrink:0}
.item{display:flex;gap:10px;align-items:center;padding:6px 10px 6px 26px;border-radius:8px;border:1px solid transparent;color:var(--muted);font-size:13px}
.item b{font:600 10px "Geist Mono",monospace;width:30px;flex-shrink:0}.item span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.item:hover,.folder:hover{background:rgba(255,255,255,.03);color:var(--fg)}
.item.on{border-color:color-mix(in srgb,var(--accent) 70%,transparent);background:color-mix(in srgb,var(--accent) 7%,transparent);color:var(--fg)}
main{flex:1;min-width:0;overflow-y:auto;height:100vh}
.wrap{max-width:900px;margin:0 auto;padding:40px 36px 80px}
.kicker{color:var(--muted);font-size:13px}h1{font-size:38px;line-height:1.15;letter-spacing:-.03em;margin:10px 0 6px}
.note{color:var(--muted);margin:0 0 28px}
.stats{display:flex;gap:12px;margin-bottom:36px}.stat{border:1px solid var(--line);background:var(--panel);border-radius:12px;padding:12px 16px}.stat b{display:block;font-size:22px}.stat span{color:var(--muted);font-size:12px}
h2{display:flex;align-items:center;gap:10px;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:44px 0 14px;font-weight:500}h2 small{color:var(--accent-soft);letter-spacing:0}
.req{border:1px solid var(--line);background:var(--panel);border-radius:14px;padding:22px 24px;margin-bottom:18px;scroll-margin-top:20px}
.req:target{border-color:color-mix(in srgb,var(--accent) 55%,transparent)}
.crumb{font-size:12px;color:var(--dim)}h3{font-size:22px;margin:4px 0 6px;letter-spacing:-.02em}
.desc{color:var(--muted);margin:0 0 16px}
.endpoint{display:flex;gap:12px;align-items:center;padding:10px 14px;border:1px solid var(--line2);border-radius:10px;background:var(--code);overflow-x:auto}
.endpoint b{font:600 12px "Geist Mono",monospace}.endpoint code{white-space:nowrap}
h4{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:22px 0 8px;font-weight:500}
table{width:100%;border-collapse:collapse;border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:13px}
th{text-align:left;font-weight:500;color:var(--muted);background:var(--panel2);font-size:12px}th,td{padding:8px 12px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}tr.off td{opacity:.5}td code{color:var(--accent-soft);word-break:break-all}
pre{margin:0;padding:14px 16px;background:var(--code);border:1px solid var(--line);border-radius:10px;overflow-x:auto;line-height:1.6}
.pill{display:inline-block;margin:0;padding:3px 10px;border:1px solid color-mix(in srgb,var(--accent) 40%,transparent);background:color-mix(in srgb,var(--accent) 6%,transparent);border-radius:7px;color:var(--accent-soft);font-size:12px}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:10px 0 0}dt{color:var(--muted);font-size:13px}dd{margin:0}
.muted{color:var(--dim)}footer{margin-top:48px;color:var(--dim);font-size:12px}
@media (max-width:760px){body{display:block}aside{position:static;width:auto;height:auto}nav{max-height:40vh}main{height:auto}.wrap{padding:24px 16px 60px}h1{font-size:28px}}
</style>
</head>
<body>
<aside>
  <div class="brand"><img src="${logoMark}" alt=""><b>reqlab</b></div>
  <div class="ws">${esc(m.workspace)}</div>
  <input class="search" type="search" placeholder="${T.search}" aria-label="${T.search}">
  <nav><div class="label">${T.collections}</div>${nav}${m.variables.length ? `<div class="label">${T.variables}</div><a class="folder" href="#variables"><span>{{ }}</span></a>` : ""}</nav>
</aside>
<main><div class="wrap">
  <div class="kicker">${T.title}</div>
  <h1>${esc(m.workspace)}</h1>
  <p class="note">${esc(T.generated)} ${T.savedOnly}</p>
  <div class="stats"><div class="stat"><b>${m.collections.length}</b><span>${T.collections}</span></div><div class="stat"><b>${m.requestCount}</b><span>${T.requests}</span></div><div class="stat"><b>${m.variables.length}</b><span>${T.variables}</span></div></div>
  ${sections || `<p class="muted">${T.empty}</p>`}
  ${vars}
  <footer>ReqLab · README.md</footer>
</div></main>
<script>
const items=[...document.querySelectorAll(".item")];
document.querySelector(".search").addEventListener("input",e=>{const q=e.target.value.trim().toLowerCase();items.forEach(a=>a.style.display=!q||a.dataset.q.includes(q)?"":"none")});
const mark=()=>items.forEach(a=>a.classList.toggle("on",a.getAttribute("href")===location.hash));addEventListener("hashchange",mark);mark();
</script>
</body>
</html>
`;
}

const FOLDER_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>';

export interface DocFile {
  path: string;
  content: string;
}

/** Todos os arquivos da pasta `doc/` (caminhos relativos a ela). */
export function renderDocFiles(m: DocModel, lang: Language, accent: string): DocFile[] {
  const T = docText(lang);
  const files: DocFile[] = [
    { path: "README.md", content: indexMarkdown(m, T) },
    { path: "index.html", content: indexHtml(m, T, lang, accent) },
  ];
  for (const c of m.collections) {
    files.push({ path: `${c.dir}/README.md`, content: collectionMarkdown(c, T) });
    for (const r of c.requests) files.push({ path: r.file, content: requestMarkdown(c, r, T) });
  }
  return files;
}
