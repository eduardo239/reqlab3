import { useEffect } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useStore } from "../store";
import type { Environment } from "../types";

// Valores de variáveis secretas ficam no cofre de senhas do sistema (src-tauri/src/secrets.rs),
// nunca no localStorage: o `partialize` do store apaga esses valores antes de persistir.
// Este hook carrega os valores ao abrir o app e grava as mudanças no cofre.

export const secretId = (envId: string, varId: string) => `${envId}/${varId}`;

/** Segredos com valor, por id no cofre. */
function collect(envs: Environment[]) {
  const out = new Map<string, string>();
  for (const e of envs)
    for (const v of e.variables) if (v.secret && v.value) out.set(secretId(e.id, v.id), v.value);
  return out;
}

/** Ids de todas as variáveis secretas (com ou sem valor). */
const secretIds = (envs: Environment[]) =>
  envs.flatMap((e) => e.variables.filter((v) => v.secret).map((v) => secretId(e.id, v.id)));

export function useSecretsSync() {
  useEffect(() => {
    if (!isTauri()) {
      useStore.setState({ secretsStatus: "unavailable" });
      return;
    }
    let last = new Map<string, string>();
    let ready = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let chain = Promise.resolve();
    let disposed = false;

    const fail = (e: unknown) => {
      console.error("keychain:", e);
      useStore.setState({ secretsStatus: "unavailable" });
    };

    const flush = () => {
      clearTimeout(timer);
      if (!ready) return;
      const desired = collect(useStore.getState().environments);
      const set = [...desired].filter(([id, v]) => last.get(id) !== v);
      const del = [...last.keys()].filter((id) => !desired.has(id));
      last = desired;
      if (!set.length && !del.length) return;
      chain = chain.then(() => invoke<void>("secrets_apply", { set, delete: del })).catch(fail);
    };

    invoke<Record<string, string>>("secrets_load", { ids: secretIds(useStore.getState().environments) })
      .then((values) => {
        if (disposed) return;
        useStore.setState((s) => ({
          secretsStatus: "ok",
          environments: s.environments.map((e) => ({
            ...e,
            variables: e.variables.map((v) => {
              const stored = v.secret ? values[secretId(e.id, v.id)] : undefined;
              // Um valor digitado antes de terminar de carregar tem prioridade.
              return stored !== undefined && !v.value ? { ...v, value: stored } : v;
            }),
          })),
        }));
        last = new Map(Object.entries(values));
        ready = true;
        flush(); // grava o que mudou durante o carregamento
      })
      .catch(fail);

    const unsub = useStore.subscribe((s, p) => {
      if (!ready || s.environments === p.environments) return;
      clearTimeout(timer);
      timer = setTimeout(flush, 400);
    });
    window.addEventListener("beforeunload", flush);
    return () => {
      disposed = true;
      flush();
      unsub();
      window.removeEventListener("beforeunload", flush);
    };
  }, []);
}
