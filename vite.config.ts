import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

/**
 * O Tauri roda com `freezePrototype: true` (Object.prototype congelado). O xterm.js faz
 * `KeyCodeUtils.toString = fn` num objeto comum, o que lança TypeError com o protótipo
 * congelado e derruba o bundle inteiro (tela preta). Trocamos a atribuição por
 * `Object.defineProperty`, que cria a propriedade própria sem tocar no protótipo.
 */
function xtermFrozenPrototypeFix(): Plugin {
  const pattern = /\b([A-Za-z_$][\w$]*)\.toString=([A-Za-z_$][\w$]*);/g;
  return {
    name: "xterm-frozen-prototype-fix",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]@xterm[\\/]xterm[\\/]lib[\\/]xterm\.mjs/.test(id)) return null;
      const out = code.replace(
        pattern,
        (_, obj, fn) => `Object.defineProperty(${obj},"toString",{value:${fn},writable:!0,configurable:!0,enumerable:!0});`,
      );
      if (out === code) this.warn("xterm: padrão `.toString=` não encontrado — verifique com freezePrototype.");
      return { code: out, map: null };
    },
  };
}

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [xtermFrozenPrototypeFix(), react(), tailwindcss()],
  // Fora do pré-bundle do dev server, para o plugin acima também valer em `npm run dev`.
  optimizeDeps: { exclude: ["@xterm/xterm"] },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
}));
