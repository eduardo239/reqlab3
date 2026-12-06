import type { KV, RequestItem } from "../types";
import { buildHeaders, buildUrl, hasBody, interpolate, toCurl } from "./http";
import { baseName } from "./util";

// Gera código equivalente à requisição em várias linguagens.
// Com `resolve` = false as {{variáveis}} ficam no código (útil para compartilhar sem expor segredos).

export type CodeLang = "curl" | "fetch" | "axios" | "python" | "go" | "csharp";

export const CODE_LANGS: { id: CodeLang; label: string }[] = [
  { id: "curl", label: "cURL" },
  { id: "fetch", label: "JavaScript · fetch" },
  { id: "axios", label: "JavaScript · axios" },
  { id: "python", label: "Python · requests" },
  { id: "go", label: "Go · net/http" },
  { id: "csharp", label: "C# · HttpClient" },
];

type Body =
  | { kind: "none" }
  | { kind: "json"; text: string; value: unknown }
  | { kind: "text"; text: string }
  | { kind: "form"; fields: [string, string][] }
  | { kind: "multipart"; fields: { name: string; value: string; file: boolean }[] }
  | { kind: "file"; path: string };

interface Spec {
  method: string;
  url: string;
  headers: [string, string][];
  /** Content-Type efetivo (cabeçalho do usuário ou padrão do tipo de corpo). */
  contentType: string;
  body: Body;
}

/** encodeURIComponent transforma {{x}} em %7B%7Bx%7D%7D — desfaz para manter a variável legível. */
const keepVars = (s: string) => s.replace(/%7B%7B([\w.-]+)%7D%7D/gi, "{{$1}}");

function buildSpec(req: RequestItem, vars: KV[], resolve: boolean): Spec {
  const v = resolve ? vars : [];
  const i = (s: string) => interpolate(s, v);
  let headers = buildHeaders(req, v);
  // Sem resolver, o Basic seria o base64 de "{{user}}:{{senha}}": mostra a origem em vez disso.
  if (!resolve && req.auth.type === "basic") {
    const expected = `Basic ${btoa(`${req.auth.username}:${req.auth.password}`)}`;
    headers = headers.map(([k, val]) =>
      k === "Authorization" && val === expected ? [k, `Basic <base64 of ${req.auth.username}:${req.auth.password}>`] : [k, val],
    );
  }
  const contentType = headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
  const rows = (r: KV[]) => r.filter((x) => x.enabled && x.key);

  let body: Body = { kind: "none" };
  if (hasBody(req)) {
    switch (req.bodyType) {
      case "form":
        body = { kind: "form", fields: rows(req.form).map((f) => [i(f.key), i(f.value)]) };
        break;
      case "multipart":
        body = { kind: "multipart", fields: rows(req.multipart).map((f) => ({ name: i(f.key), value: i(f.value), file: f.type === "file" })) };
        break;
      case "binary":
        body = { kind: "file", path: i(req.bodyFile) };
        break;
      default: {
        const text = i(req.body);
        if (req.bodyType === "json") {
          try {
            body = { kind: "json", text, value: JSON.parse(text) };
            break;
          } catch {
            /* JSON inválido (ou com variáveis fora de aspas): vai como texto */
          }
        }
        body = { kind: "text", text };
      }
    }
  }
  return { method: req.method, url: keepVars(buildUrl(req, v)), headers, contentType, body };
}

const isJsonType = (ct: string) => /^application\/json\s*(;|$)/i.test(ct.trim());
const q = (s: string) => JSON.stringify(s); // literal de string válido em JS, Python, Go e C#
const indent = (text: string, pad: string) => text.replace(/\n/g, `\n${pad}`);

// ───────────────────────────── JavaScript ─────────────────────────────

function jsHeaders(headers: [string, string][], pad: string) {
  if (!headers.length) return "{}";
  return `{\n${headers.map(([k, v]) => `${pad}  ${q(k)}: ${q(v)},`).join("\n")}\n${pad}}`;
}

/** Linhas que preparam o corpo (FormData, arquivos) e a expressão do corpo. */
function jsBody(spec: Spec, forAxios: boolean): { setup: string[]; expr: string | null; imports: string[] } {
  const b = spec.body;
  switch (b.kind) {
    case "none":
      return { setup: [], expr: null, imports: [] };
    case "json":
      return forAxios
        ? { setup: [], expr: indent(JSON.stringify(b.value, null, 2), "  "), imports: [] }
        : { setup: [], expr: `JSON.stringify(${indent(JSON.stringify(b.value, null, 2), "  ")})`, imports: [] };
    case "text":
      return { setup: [], expr: q(b.text), imports: [] };
    case "form":
      return {
        setup: [],
        expr: `new URLSearchParams([\n${b.fields.map(([k, v]) => `    [${q(k)}, ${q(v)}],`).join("\n")}\n  ])`,
        imports: [],
      };
    case "multipart": {
      const hasFile = b.fields.some((f) => f.file);
      const setup = ["const form = new FormData();"];
      for (const f of b.fields)
        setup.push(
          f.file
            ? `form.append(${q(f.name)}, await openAsBlob(${q(f.value)}), ${q(baseName(f.value))});`
            : `form.append(${q(f.name)}, ${q(f.value)});`,
        );
      return { setup, expr: "form", imports: hasFile ? ['import { openAsBlob } from "node:fs";'] : [] };
    }
    case "file":
      return { setup: [], expr: `await openAsBlob(${q(b.path)})`, imports: ['import { openAsBlob } from "node:fs";'] };
  }
}

function genFetch(spec: Spec) {
  const body = jsBody(spec, false);
  const opts = [`  method: ${q(spec.method)},`];
  if (spec.headers.length) opts.push(`  headers: ${jsHeaders(spec.headers, "  ")},`);
  if (body.expr) opts.push(`  body: ${body.expr},`);
  return [
    ...body.imports,
    ...(body.imports.length ? [""] : []),
    ...body.setup,
    ...(body.setup.length ? [""] : []),
    `const response = await fetch(${q(spec.url)}, {`,
    ...opts,
    "});",
    "",
    "console.log(response.status);",
    "console.log(await response.text());",
  ].join("\n");
}

function genAxios(spec: Spec) {
  const body = jsBody(spec, true);
  // axios serializa objetos como JSON e já define o Content-Type.
  const headers = spec.body.kind === "json" && isJsonType(spec.contentType)
    ? spec.headers.filter(([k]) => k.toLowerCase() !== "content-type")
    : spec.headers;
  const opts = [`  method: ${q(spec.method.toLowerCase())},`, `  url: ${q(spec.url)},`];
  if (headers.length) opts.push(`  headers: ${jsHeaders(headers, "  ")},`);
  if (body.expr) opts.push(`  data: ${body.expr},`);
  opts.push("  validateStatus: () => true, // não lança erro em 4xx/5xx");
  return [
    'import axios from "axios";',
    ...body.imports,
    "",
    ...body.setup,
    ...(body.setup.length ? [""] : []),
    "const response = await axios.request({",
    ...opts,
    "});",
    "",
    "console.log(response.status);",
    "console.log(response.data);",
  ].join("\n");
}

// ───────────────────────────── Python ─────────────────────────────

function pyValue(v: unknown, pad = ""): string {
  if (v === null || v === undefined) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (typeof v === "number" || typeof v === "string") return JSON.stringify(v);
  const inner = `${pad}    `;
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    return `[\n${v.map((x) => `${inner}${pyValue(x, inner)},`).join("\n")}\n${pad}]`;
  }
  const entries = Object.entries(v as Record<string, unknown>);
  if (!entries.length) return "{}";
  return `{\n${entries.map(([k, x]) => `${inner}${q(k)}: ${pyValue(x, inner)},`).join("\n")}\n${pad}}`;
}

const pyDict = (pairs: [string, string][]) => {
  const keys = pairs.map(([k]) => k);
  // Chaves repetidas: lista de tuplas (o requests aceita e envia todas).
  if (new Set(keys).size !== keys.length) return `[\n${pairs.map(([k, v]) => `    (${q(k)}, ${q(v)}),`).join("\n")}\n]`;
  return `{\n${pairs.map(([k, v]) => `    ${q(k)}: ${q(v)},`).join("\n")}\n}`;
};

function genPython(spec: Spec) {
  const b = spec.body;
  const lines = ["import requests", "", `url = ${q(spec.url)}`];
  const args = ["url"];
  let headers = spec.headers;
  let withFile: string | null = null;

  if (b.kind === "json" && isJsonType(spec.contentType)) {
    // json= já serializa e define Content-Type: application/json.
    headers = headers.filter(([k]) => k.toLowerCase() !== "content-type");
    lines.push(`payload = ${pyValue(b.value)}`);
    args.push("json=payload");
  } else if (b.kind === "json" || b.kind === "text") {
    lines.push(`payload = ${q(b.text)}`);
    args.push("data=payload");
  } else if (b.kind === "form") {
    lines.push(`payload = ${pyDict(b.fields)}`);
    args.push("data=payload");
  } else if (b.kind === "multipart") {
    const text = b.fields.filter((f) => !f.file).map((f): [string, string] => [f.name, f.value]);
    const files = b.fields.filter((f) => f.file);
    if (text.length) {
      lines.push(`payload = ${pyDict(text)}`);
      args.push("data=payload");
    }
    if (files.length) {
      lines.push(
        `files = [\n${files.map((f) => `    (${q(f.name)}, (${q(baseName(f.value))}, open(${q(f.value)}, "rb"))),`).join("\n")}\n]`,
      );
      args.push("files=files");
    }
  } else if (b.kind === "file") {
    withFile = b.path;
    args.push("data=f");
  }

  if (headers.length) {
    lines.splice(3, 0, `headers = ${pyDict(headers)}`);
    args.splice(1, 0, "headers=headers");
  }
  const call = `response = requests.request(${q(spec.method)}, ${args.join(", ")})`;
  lines.push("");
  if (withFile) lines.push(`with open(${q(withFile)}, "rb") as f:`, `    ${call}`);
  else lines.push(call);
  lines.push("", "print(response.status_code)", "print(response.text)");
  return lines.join("\n");
}

// ───────────────────────────── Go ─────────────────────────────

/** Literal Go: string crua com crases quando possível (corpos com aspas ficam legíveis). */
const goStr = (s: string) => (s.includes("`") || s.includes("\r") ? JSON.stringify(s) : s.includes("\n") || s.includes('"') ? `\`${s}\`` : JSON.stringify(s));

function genGo(spec: Spec) {
  const b = spec.body;
  const imports = new Set(["fmt", "io", "net/http"]);
  const pre: string[] = [];
  let bodyExpr = "nil";
  const headers = [...spec.headers];
  const check = ["\tif err != nil {", "\t\tpanic(err)", "\t}"];

  switch (b.kind) {
    case "json":
    case "text":
      imports.add("strings");
      pre.push(`\tbody := strings.NewReader(${goStr(b.kind === "json" ? JSON.stringify(b.value, null, 2) : b.text)})`);
      bodyExpr = "body";
      break;
    case "form":
      imports.add("strings");
      imports.add("net/url");
      pre.push("\tform := url.Values{}");
      for (const [k, v] of b.fields) pre.push(`\tform.Add(${goStr(k)}, ${goStr(v)})`);
      pre.push("\tbody := strings.NewReader(form.Encode())");
      bodyExpr = "body";
      break;
    case "multipart":
      imports.add("bytes");
      imports.add("mime/multipart");
      pre.push("\tvar body bytes.Buffer", "\tw := multipart.NewWriter(&body)");
      for (const f of b.fields) {
        if (!f.file) {
          pre.push(`\tw.WriteField(${goStr(f.name)}, ${goStr(f.value)})`);
          continue;
        }
        imports.add("os");
        imports.add("path/filepath");
        pre.push(
          "\t{",
          `\t\tf, err := os.Open(${goStr(f.value)})`,
          ...check.map((l) => `\t${l}`),
          `\t\tpart, err := w.CreateFormFile(${goStr(f.name)}, filepath.Base(f.Name()))`,
          ...check.map((l) => `\t${l}`),
          "\t\tio.Copy(part, f)",
          "\t\tf.Close()",
          "\t}",
        );
      }
      pre.push("\tw.Close()");
      bodyExpr = "&body";
      // O boundary vem do writer; um Content-Type manual quebraria o envio.
      for (let i = headers.length - 1; i >= 0; i--) if (headers[i][0].toLowerCase() === "content-type") headers.splice(i, 1);
      headers.push(["Content-Type", "\u0000w.FormDataContentType()"]);
      break;
    case "file":
      imports.add("os");
      pre.push(`\tbody, err := os.Open(${goStr(b.path)})`, ...check, "\tdefer body.Close()");
      bodyExpr = "body";
      break;
  }

  const lines = [
    "package main",
    "",
    "import (",
    ...[...imports].sort().map((i) => `\t${JSON.stringify(i)}`),
    ")",
    "",
    "func main() {",
    ...pre,
    ...(pre.length ? [""] : []),
    `\treq, err := http.NewRequest(${goStr(spec.method)}, ${goStr(spec.url)}, ${bodyExpr})`,
    ...check,
    ...headers.map(([k, v]) => `\treq.Header.Set(${goStr(k)}, ${v.startsWith("\u0000") ? v.slice(1) : goStr(v)})`),
    "",
    "\tres, err := http.DefaultClient.Do(req)",
    ...check,
    "\tdefer res.Body.Close()",
    "",
    "\tdata, err := io.ReadAll(res.Body)",
    ...check,
    "\tfmt.Println(res.Status)",
    "\tfmt.Println(string(data))",
    "}",
  ];
  return lines.join("\n");
}

// ───────────────────────────── C# ─────────────────────────────

/** String verbatim do C# (@"..."): só as aspas precisam ser dobradas. */
const csStr = (s: string) => (/[\n"\\]/.test(s) ? `@"${s.replace(/"/g, '""')}"` : JSON.stringify(s));

function genCSharp(spec: Spec) {
  const b = spec.body;
  const lines = [
    "using System.Net.Http.Headers;",
    "",
    "using var client = new HttpClient();",
    `using var request = new HttpRequestMessage(new HttpMethod(${csStr(spec.method)}), ${csStr(spec.url)});`,
  ];
  // Content-Type é cabeçalho do conteúdo no .NET: não pode ir em request.Headers.
  for (const [k, v] of spec.headers)
    if (k.toLowerCase() !== "content-type") lines.push(`request.Headers.TryAddWithoutValidation(${csStr(k)}, ${csStr(v)});`);

  const setType = () => {
    if (spec.contentType) lines.push(`request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(${csStr(spec.contentType)});`);
  };
  switch (b.kind) {
    case "json":
    case "text":
      lines.push("", `request.Content = new StringContent(${csStr(b.kind === "json" ? JSON.stringify(b.value, null, 2) : b.text)});`);
      setType();
      break;
    case "form":
      lines.push(
        "",
        "request.Content = new FormUrlEncodedContent(new[]",
        "{",
        ...b.fields.map(([k, v]) => `    new KeyValuePair<string, string>(${csStr(k)}, ${csStr(v)}),`),
        "});",
      );
      break;
    case "multipart":
      lines.push("", "var form = new MultipartFormDataContent();");
      for (const f of b.fields)
        lines.push(
          f.file
            ? `form.Add(new StreamContent(File.OpenRead(${csStr(f.value)})), ${csStr(f.name)}, ${csStr(baseName(f.value))});`
            : `form.Add(new StringContent(${csStr(f.value)}), ${csStr(f.name)});`,
        );
      lines.push("request.Content = form;");
      break;
    case "file":
      lines.push("", `request.Content = new StreamContent(File.OpenRead(${csStr(b.path)}));`);
      setType();
      break;
  }
  lines.push(
    "",
    "using var response = await client.SendAsync(request);",
    "Console.WriteLine((int)response.StatusCode);",
    "Console.WriteLine(await response.Content.ReadAsStringAsync());",
  );
  return lines.join("\n");
}

// ───────────────────────────── Entrada ─────────────────────────────

export function generateCode(lang: CodeLang, req: RequestItem, vars: KV[], resolve = true): string {
  if (lang === "curl") {
    let out = keepVars(toCurl(req, resolve ? vars : []));
    if (!resolve && req.auth.type === "basic")
      out = out.replace(`Basic ${btoa(`${req.auth.username}:${req.auth.password}`)}`, `Basic <base64 of ${req.auth.username}:${req.auth.password}>`);
    return out;
  }
  const spec = buildSpec(req, vars, resolve);
  switch (lang) {
    case "fetch":
      return genFetch(spec);
    case "axios":
      return genAxios(spec);
    case "python":
      return genPython(spec);
    case "go":
      return genGo(spec);
    case "csharp":
      return genCSharp(spec);
  }
}
