// A versão do app vive só no package.json.
//   - src-tauri/tauri.conf.json aponta para ele ("version": "../package.json");
//   - este script copia a versão para src-tauri/Cargo.toml e src-tauri/Cargo.lock.
//
// Uso:
//   node scripts/sync-version.mjs          sincroniza (roda sozinho no `npm version`)
//   node scripts/sync-version.mjs --check  só confere; sai com erro se algo estiver diferente (CI)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const check = process.argv.includes("--check");

const version = JSON.parse(read("package.json")).version;
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) {
  console.error(`Versão inválida no package.json: ${version}`);
  process.exit(1);
}

const problems = [];

// tauri.conf.json precisa continuar apontando para o package.json.
const tauriVersion = JSON.parse(read("src-tauri/tauri.conf.json")).version;
if (tauriVersion !== "../package.json")
  problems.push(`src-tauri/tauri.conf.json: "version" deve ser "../package.json" (está "${tauriVersion}")`);

// [package] version do Cargo.toml (a primeira linha `version =` do arquivo).
const cargoToml = read("src-tauri/Cargo.toml");
const tomlRe = /^(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m;
const tomlMatch = tomlRe.exec(cargoToml);
if (!tomlMatch) problems.push("src-tauri/Cargo.toml: [package] version não encontrado");

// Entrada do próprio pacote no Cargo.lock.
const cargoLock = read("src-tauri/Cargo.lock");
const lockRe = /(\[\[package\]\]\nname = "reqlab"\nversion = ")([^"]+)(")/;
const lockMatch = lockRe.exec(cargoLock);
if (!lockMatch) problems.push('src-tauri/Cargo.lock: pacote "reqlab" não encontrado');

if (check) {
  if (tomlMatch && tomlMatch[2] !== version) problems.push(`src-tauri/Cargo.toml: ${tomlMatch[2]} ≠ package.json ${version}`);
  if (lockMatch && lockMatch[2] !== version) problems.push(`src-tauri/Cargo.lock: ${lockMatch[2]} ≠ package.json ${version}`);
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    console.error("Rode `node scripts/sync-version.mjs` (ou use `npm version <versão>`).");
    process.exit(1);
  }
  console.log(`✓ versão ${version} consistente`);
} else {
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    process.exit(1);
  }
  writeFileSync(root + "src-tauri/Cargo.toml", cargoToml.replace(tomlRe, `$1${version}$3`));
  writeFileSync(root + "src-tauri/Cargo.lock", cargoLock.replace(lockRe, `$1${version}$3`));
  console.log(`versão ${version} copiada para Cargo.toml e Cargo.lock`);
}
