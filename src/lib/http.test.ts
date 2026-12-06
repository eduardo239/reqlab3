import { describe, expect, it } from "vitest";
import { buildBody, buildHeaders, buildUrl, hasBody, interpolate, toCurl } from "./http";
import { makeRequest } from "./testing";
import { kv } from "./util";

const vars = [kv("base", "https://api.test"), kv("tok", "abc"), { ...kv("off", "x"), enabled: false }];

describe("interpolate", () => {
  it("substitui variáveis ativas e mantém as desconhecidas", () => {
    expect(interpolate("{{base}}/a?t={{ tok }}", vars)).toBe("https://api.test/a?t=abc");
    expect(interpolate("{{off}} {{nope}}", vars)).toBe("{{off}} {{nope}}");
  });
});

describe("buildUrl", () => {
  it("anexa parâmetros ativos codificados", () => {
    const req = makeRequest({
      url: "{{base}}/s?x=1",
      params: [kv("q", "a b&c"), kv("t", "{{tok}}"), { ...kv("skip", "1"), enabled: false }],
    });
    expect(buildUrl(req, vars)).toBe("https://api.test/s?x=1&q=a%20b%26c&t=abc");
  });
});

describe("buildHeaders", () => {
  it("adiciona auth e Content-Type conforme o tipo de corpo", () => {
    const req = makeRequest({ method: "POST", bodyType: "xml", body: "<a/>", auth: { type: "bearer", token: "{{tok}}", username: "", password: "" } });
    expect(buildHeaders(req, vars)).toEqual([
      ["Authorization", "Bearer abc"],
      ["Content-Type", "application/xml"],
    ]);
  });

  it("respeita Content-Type e Authorization definidos pelo usuário", () => {
    const req = makeRequest({
      method: "POST",
      body: "{}",
      headers: [kv("content-type", "application/vnd.api+json"), kv("Authorization", "Token x")],
      auth: { type: "basic", token: "", username: "u", password: "p" },
    });
    expect(buildHeaders(req, vars)).toEqual([
      ["content-type", "application/vnd.api+json"],
      ["Authorization", "Token x"],
    ]);
  });

  it("não define Content-Type em multipart (o boundary vem do cliente)", () => {
    const req = makeRequest({ method: "POST", bodyType: "multipart", multipart: [kv("a", "1")] });
    expect(buildHeaders(req, vars)).toEqual([]);
  });
});

describe("corpo", () => {
  it("GET e HEAD nunca têm corpo", () => {
    expect(hasBody(makeRequest({ body: "{}" }))).toBe(false);
    expect(hasBody(makeRequest({ method: "HEAD", body: "{}" }))).toBe(false);
  });

  it("form vira x-www-form-urlencoded só com campos ativos", () => {
    const req = makeRequest({ method: "POST", bodyType: "form", form: [kv("a", "x y"), kv("t", "{{tok}}"), { ...kv("z", "1"), enabled: false }] });
    expect(buildBody(req, vars)).toEqual({ type: "text", content: "a=x+y&t=abc" });
  });

  it("multipart marca os arquivos", () => {
    const req = makeRequest({ method: "POST", bodyType: "multipart", multipart: [kv("n", "1"), { ...kv("f", "/tmp/a.png"), type: "file" }] });
    expect(buildBody(req, vars)).toEqual({
      type: "multipart",
      parts: [
        { name: "n", value: "1", file: false },
        { name: "f", value: "/tmp/a.png", file: true },
      ],
    });
  });

  it("binário sem arquivo não tem corpo", () => {
    expect(buildBody(makeRequest({ method: "PUT", bodyType: "binary" }), vars)).toBeNull();
  });
});

describe("toCurl", () => {
  it("escapa aspas simples e usa a flag certa por tipo", () => {
    const req = makeRequest({ method: "POST", bodyType: "text", body: "it's", url: "{{base}}/x" });
    expect(toCurl(req, vars)).toBe(
      ["curl -X POST 'https://api.test/x'", "  -H 'Content-Type: text/plain'", "  --data 'it'\\''s'"].join(" \\\n"),
    );
  });
});
