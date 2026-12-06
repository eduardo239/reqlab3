import { useEffect } from "react";
import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useStore } from "../store";

// Atualização automática pelo tauri-plugin-updater. O app lê
//   https://github.com/eduardo239/reqlab3/releases/latest/download/latest.json
// (gerado pelo workflow de release) e só aceita pacotes assinados com a chave do projeto.
// Rascunhos não contam: a atualização só aparece depois de "Publish release".

export type UpdateStatus = "idle" | "checking" | "none" | "available" | "downloading" | "installing" | "error";

interface UpdaterState {
  appVersion: string;
  status: UpdateStatus;
  version: string | null;
  notes: string;
  /** 0–100 durante o download (null quando o servidor não informa o tamanho). */
  progress: number | null;
  error: string | null;
  lastChecked: number | null;
}

export const useUpdater = create<UpdaterState>(() => ({
  appVersion: "",
  status: "idle",
  version: null,
  notes: "",
  progress: null,
  error: null,
  lastChecked: null,
}));

let pending: Update | null = null;

/** Procura uma versão nova. `silent`: erros não aparecem na interface (verificação automática). */
export async function checkForUpdate(silent = false) {
  if (!isTauri()) return;
  const st = useUpdater.getState().status;
  if (st === "checking" || st === "downloading" || st === "installing") return;
  useUpdater.setState({ status: "checking", error: null });
  try {
    const update = await check();
    pending = update;
    useUpdater.setState({
      status: update ? "available" : "none",
      version: update?.version ?? null,
      notes: update?.body ?? "",
      lastChecked: Date.now(),
    });
  } catch (e) {
    // Sem release publicada ainda, sem internet, ou pacote .deb/.rpm: na verificação automática, fica quieto.
    useUpdater.setState({ status: silent ? "idle" : "error", error: String(e), lastChecked: Date.now() });
  }
}

/** Baixa, instala e reinicia o app. */
export async function installUpdate() {
  if (!pending) return;
  let total = 0;
  let received = 0;
  useUpdater.setState({ status: "downloading", progress: null, error: null });
  try {
    await pending.downloadAndInstall((event) => {
      if (event.event === "Started") total = event.data.contentLength ?? 0;
      else if (event.event === "Progress") {
        received += event.data.chunkLength;
        if (total) useUpdater.setState({ progress: Math.min(100, Math.round((received / total) * 100)) });
      } else if (event.event === "Finished") useUpdater.setState({ status: "installing" });
    });
    // No Windows o instalador já fecha o app; nos outros sistemas reinicia aqui.
    await relaunch();
  } catch (e) {
    useUpdater.setState({ status: "error", error: String(e) });
  }
}

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** Lê a versão do app e, se ativado nas configurações, verifica atualizações ao abrir e a cada 6 h. */
export function useAutoUpdate() {
  const enabled = useStore((s) => s.settings.autoUpdate);
  useEffect(() => {
    if (!isTauri()) return;
    getVersion()
      .then((appVersion) => useUpdater.setState({ appVersion }))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!isTauri() || !enabled) return;
    const first = setTimeout(() => checkForUpdate(true), 5000);
    const every = setInterval(() => checkForUpdate(true), SIX_HOURS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [enabled]);
}
