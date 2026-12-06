import { describe, expect, it } from "vitest";
import { generateCode } from "./codegen";
import { makeRequest } from "./testing";
import { kv } from "./util";

const vars = [kv("base", "https://api.test"), kv("tok", "s3cret")];
const req = makeRequest({
  method: "POST",
  url: "{{base}}/items",
  bodyType: "json",
  body: '{"ok":true,"n":null}',
  auth: { type: "bearer", token: "{{tok}}", username: "", password: "" },
});

describe("generateCode", () => {
  it("Python usa json= com literais Python", () => {
    const code = generateCode("python", req, vars);
    expect(code).toContain('url = "https://api.test/items"');
    expect(code).toContain('"ok": True');
    expect(code).toContain('"n": None');
    expect(code).toContain('requests.request("POST", url, headers=headers, json=payload)');
    expect(code).not.toContain("Content-Type");
  });

  it("sem resolver, mantém as variáveis (nada de segredos no código)", () => {
    for (const lang of ["curl", "fetch", "axios", "python", "go", "csharp"] as const) {
      const code = generateCode(lang, req, vars, false);
      expect(code, lang).not.toContain("s3cret");
      expect(code, lang).toContain("{{tok}}");
    }
  });

  it("C# põe o Content-Type no conteúdo, não em request.Headers", () => {
    const code = generateCode("csharp", req, vars);
    expect(code).toContain('MediaTypeHeaderValue.Parse("application/json")');
    expect(code).not.toMatch(/Headers\.TryAddWithoutValidation\("Content-Type"/);
  });

  it("Go multipart usa o Content-Type do writer", () => {
    const multi = makeRequest({ method: "POST", bodyType: "multipart", multipart: [kv("a", "1")] });
    expect(generateCode("go", multi, vars)).toContain("req.Header.Set(\"Content-Type\", w.FormDataContentType())");
  });
});
