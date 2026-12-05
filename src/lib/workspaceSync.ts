import { useEffect } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useStore } from "../store";
import { buildFiles, type CollectionFile } from "./workspaceFiles";
import { buildDocModel, renderDocFiles } from "./docs";

// Mantém em dia, em cada workspace cuja pasta é um repositório Git:
//   - reqlab/collections/*.json  (as coleções, para versionar e compartilhar)
//   - doc/                       (a documentação gerada; `git add .` já a inclui)

let schedule: (() => void) | null = null;
let flush: (() => Promise<void>) | null = null;

/** Pede uma sincronização em breve (ex.: logo após `git init` ou `git clone`). */
export const requestWorkspaceSync = () => schedule?.();

/** Sincroniza agora e espera terminar (ex.: antes do `git add .`). */
export const syncWorkspacesNow = () => flush?.() ?? Promise.resolve();

export function useWorkspaceSync() {
  useEffect(() => {
    if (!isTauri()) return;
    const last = new Map<string, { wsId: string; path: string; name: string; content: string }>();
    const synced = new Map<string, string>(); // workspace -> pasta já sincronizada
    const lastDocs = new Map<string, string>(); // workspace -> "pasta + conteúdo" da última doc gravada
    let timer: ReturnType<typeof setTimeout> | undefined;
    let chain = Promise.resolve();

    const syncCollections = async (wsId: string, path: string) => {
      const s = useStore.getState();
      const fresh = synced.get(wsId) !== path;
      const files = buildFiles(s.collections, s.requests, wsId);
      const writes: CollectionFile[] = [];
      const deletes: string[] = [];
      for (const f of files) {
        const prev = last.get(f.collectionId);
        const samePlace = prev?.path === path;
        if (fresh || !samePlace || prev.content !== f.content || prev.name !== f.name)
          writes.push({ name: f.name, content: f.content });
        if (!fresh && samePlace && prev.name !== f.name) deletes.push(prev.name); // coleção renomeada
      }
      if (!fresh)
        for (const [colId, prev] of last)
          if (prev.wsId === wsId && prev.path === path && !files.some((f) => f.collectionId === colId))
            deletes.push(prev.name); // coleção excluída
      if (writes.length || deletes.length) {
        // Na primeira vez (ou se a pasta mudou) só cria arquivos novos: não sobrescreve um `git pull`.
        await invoke("collections_sync", { path, writes, deletes, createOnly: fresh });
        for (const [colId, prev] of last) if (prev.wsId === wsId) last.delete(colId);
        for (const f of files) last.set(f.collectionId, { wsId, path, name: f.name, content: f.content });
      }
      synced.set(wsId, path);
    };

    const syncDocs = async (wsId: string, path: string) => {
      const s = useStore.getState();
      const ws = s.workspaces.find((w) => w.id === wsId);
      // Workspace sem coleções só regrava a doc se ela já foi gerada (ex.: excluiu a última coleção).
      if (!ws || (!s.collections.some((c) => c.workspaceId === wsId) && !lastDocs.has(wsId))) return;
      const model = buildDocModel(ws.name, s.collections, s.requests, s.environments, wsId);
      const files = renderDocFiles(model, s.settings.language, s.settings.accent);
      const key = path + "\n" + JSON.stringify(files);
      if (lastDocs.get(wsId) === key) return;
      await invoke("docs_write", { path, files, requireRepo: true });
      lastDocs.set(wsId, key);
    };

    const run = async () => {
      for (const ws of useStore.getState().workspaces) {
        const path = ws.path.trim();
        if (!path) continue;
        try {
          await syncCollections(ws.id, path);
          await syncDocs(ws.id, path);
        } catch {
          // Pasta inexistente ou ainda não é repositório: tenta de novo na próxima mudança.
        }
      }
    };

    // Uma sincronização por vez, na ordem pedida.
    const enqueue = () => (chain = chain.then(run, run));
    schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(enqueue, 600);
    };
    flush = () => {
      clearTimeout(timer);
      return enqueue();
    };

    schedule();
    const unsub = useStore.subscribe((s, p) => {
      if (
        s.collections !== p.collections ||
        s.requests !== p.requests ||
        s.workspaces !== p.workspaces ||
        s.environments !== p.environments ||
        s.settings.language !== p.settings.language ||
        s.settings.accent !== p.settings.accent
      )
        schedule?.();
    });
    return () => {
      clearTimeout(timer);
      schedule = null;
      flush = null;
      unsub();
    };
  }, []);
}
