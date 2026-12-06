import { describe, expect, it } from "vitest";
import { ImportError, importText, parseCurl, shellSplit } from "./importers";

describe("shellSplit", () => {
  it("entende aspas, $'...' e continuação de linha", () => {
    expect(shellSplit(`curl 'a b' "c \\"d\\"" $'e\\'f' \\\n g`)).toEqual(["curl", "a b", 'c "d"', "e'f", "g"]);
  });
});

describe("parseCurl", () => {
  it("cURL do Chrome: método, query, auth e corpo JSON", () => {
    const r = parseCurl(`curl 'https://x.dev/u?page=2' -H 'authorization: Bearer t0k' -H 'content-type: application/json' --data-raw '{"a":1}' --compressed`);
    expect(r.method).toBe("POST");
    expect(r.url).toBe("https://x.dev/u");
    expect(r.params.map((p) => [p.key, p.value])).toEqual([["page", "2"]]);
    expect(r.auth).toMatchObject({ type: "bearer", token: "t0k" });
    expect(r.headers).toEqual([]); // Content-Type padrão do JSON é removido
    expect(r).toMatchObject({ bodyType: "json", body: '{"a":1}' });
  });

  it("-F com arquivo vira multipart; -u vira Basic", () => {
    const r = parseCurl(`curl -u me:p:w -F 'doc=@/tmp/a.pdf;type=application/pdf' -F t=hi https://x.dev/up`);
    expect(r.auth).toMatchObject({ type: "basic", username: "me", password: "p:w" });
    expect(r.bodyType).toBe("multipart");
    expect(r.multipart.map((f) => [f.key, f.value, f.type ?? "text"])).toEqual([
      ["doc", "/tmp/a.pdf", "file"],
      ["t", "hi", "text"],
    ]);
  });

  it("-d sem Content-Type e não-JSON vira formulário", () => {
    const r = parseCurl(`curl -d 'a=1&b=two%20words' x.dev/f`);
    expect(r.url).toBe("http://x.dev/f");
    expect(r.bodyType).toBe("form");
    expect(r.form.map((f) => [f.key, f.value])).toEqual([["a", "1"], ["b", "two words"]]);
  });
});

describe("importText", () => {
  it("Postman: pastas viram coleções e a auth é herdada", async () => {
    const r = await importText(
      JSON.stringify({
        info: { name: "Shop", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
        auth: { type: "bearer", bearer: [{ key: "token", value: "{{tk}}" }] },
        variable: [{ key: "base", value: "https://shop.dev" }],
        item: [{ name: "Admin", item: [{ name: "Create", request: { method: "POST", url: "{{base}}/items", body: { mode: "urlencoded", urlencoded: [{ key: "a", value: "1" }] } } }] }],
      }),
    );
    expect(r.format).toBe("postman");
    expect(r.collections.map((c) => c.name)).toEqual(["Shop / Admin"]);
    expect(r.collections[0].requests[0]).toMatchObject({ method: "POST", bodyType: "form", auth: { type: "bearer", token: "{{tk}}" } });
    expect(r.variables).toEqual([{ key: "base", value: "https://shop.dev", description: "" }]);
  });

  it("OpenAPI em YAML: base_url, parâmetros de caminho e corpo de exemplo", async () => {
    const r = await importText(`openapi: 3.0.0
info: { title: Pets }
servers: [ { url: "https://api.pets.dev/v1/" } ]
paths:
  /pets/{id}:
    put:
      tags: [pets]
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { name: { type: string, example: Rex }, age: { type: integer } } }
`);
    expect(r.format).toBe("openapi");
    expect(r.variables[0]).toMatchObject({ key: "base_url", value: "https://api.pets.dev/v1" });
    const req = r.collections[0].requests[0];
    expect(req.url).toBe("{{base_url}}/pets/{{id}}");
    expect(JSON.parse(req.body)).toEqual({ name: "Rex", age: 0 });
  });

  it("formato desconhecido gera ImportError", async () => {
    await expect(importText(`{"hello": 1}`)).rejects.toBeInstanceOf(ImportError);
  });
});
