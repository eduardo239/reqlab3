import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Collection, Environment, HistoryEntry, RequestItem, ResponseData, Workspace } from "./types";
import { DEFAULT_WORKSPACE_ID, seedCollections, seedEnvironments, seedRequests, seedWorkspaces } from "./lib/seed";
import { CancelledError, FileInBrowserError, InvalidUrlError, REQUEST_TIMEOUT_S, cancelRequest, sendRequest } from "./lib/http";
import { EMPTY_BODY, kv, uid } from "./lib/util";
import type { ImportResult } from "./lib/importers";
import type { CodeLang } from "./lib/codegen";
import { translate, type Language } from "./i18n";

export interface Settings {
  compact: boolean;
  rounded: boolean;
  accent: string;
  language: Language;
  /** Última linguagem escolhida em "Código". */
  codeLang: CodeLang;
  /** Procura versões novas ao abrir o app (e a cada 6 h). */
  autoUpdate: boolean;
}

export const DEFAULT_SETTINGS: Settings = { compact: false, rounded: true, accent: "#22c55e", language: "en", codeLang: "curl", autoUpdate: true };

export type View = "requests" | "settings" | "workspace" | "docs";

const seedData = (lang: Language = "en") => ({
  workspaces: seedWorkspaces(translate(lang, "myWorkspace")),
  activeWorkspaceId: DEFAULT_WORKSPACE_ID,
  collections: seedCollections(),
  requests: seedRequests(),
  drafts: {},
  openTabs: ["list-products"],
  activeTabId: "list-products",
  environments: seedEnvironments(),
  activeEnvId: "sandbox",
  history: [],
});

interface State {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  collections: Collection[];
  requests: RequestItem[];
  /** Edições ainda não salvas, por ID de requisição. */
  drafts: Record<string, RequestItem>;
  openTabs: string[];
  activeTabId: string | null;
  environments: Environment[];
  activeEnvId: string;
  history: HistoryEntry[];
  responses: Record<string, ResponseData>;
  loading: Record<string, boolean>;
  search: string;
  /** Cofre de senhas do sistema (variáveis secretas): carregando, ok ou indisponível. */
  secretsStatus: "loading" | "ok" | "unavailable";
  settings: Settings;
  view: View;
  /** Painel de terminal visível. */
  terminalOpen: boolean;
  /** Barra lateral recolhida (só ícones). */
  sidebarCollapsed: boolean;
  /** Painel de variáveis à direita da requisição. */
  variablesOpen: boolean;
  /** Largura do painel de requisição em relação ao de resposta (0,25–0,75). */
  splitRatio: number;
  /** Último shell escolhido (id de `terminal_shells`). */
  terminalShell: string | null;
  /** Incrementado para pedir ao painel um novo terminal na pasta do workspace. */
  terminalNonce: number;

  activeWorkspace: () => Workspace;
  setWorkspace: (id: string) => void;
  addWorkspace: () => void;
  updateWorkspace: (id: string, patch: Partial<Omit<Workspace, "id">>) => void;
  removeWorkspace: (id: string) => void;
  /** Substitui as coleções do workspace pelas lidas da pasta (reqlab/collections). */
  loadWorkspaceCollections: (id: string, collections: Collection[], requests: RequestItem[]) => void;
  setTerminalOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setVariablesOpen: (open: boolean) => void;
  setSplitRatio: (ratio: number) => void;
  openTerminal: () => void;
  setTerminalShell: (id: string) => void;
  current: (id: string) => RequestItem | undefined;
  activeEnv: () => Environment;
  openRequest: (id: string) => void;
  closeTab: (id: string) => void;
  closeAll: () => void;
  closeOthers: (id: string) => void;
  closeToRight: (id: string) => void;
  renameRequest: (id: string, name: string) => void;
  newRequest: (collectionId?: string) => void;
  updateDraft: (id: string, patch: Partial<RequestItem>) => void;
  save: (id: string) => void;
  saveAll: () => void;
  discard: (id: string) => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
  addCollection: () => void;
  /** Adiciona coleções importadas ao workspace ativo e as variáveis novas ao ambiente ativo. */
  importData: (result: ImportResult) => { collections: number; requests: number; variables: string[] };
  renameCollection: (id: string, name: string) => void;
  /** Exclui a coleção e todas as requisições dela (rascunhos e abas incluídos). */
  removeCollection: (id: string) => void;
  toggleCollection: (id: string, expanded?: boolean) => void;
  setEnv: (id: string) => void;
  updateEnv: (id: string, patch: Partial<Environment>) => void;
  setSearch: (s: string) => void;
  send: (id: string) => Promise<void>;
  /** Cancela a requisição em andamento da aba. */
  cancel: (id: string) => void;
  clearHistory: () => void;
  setSettings: (patch: Partial<Settings>) => void;
  setView: (view: View) => void;
  resetData: () => void;
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      ...seedData(),
      responses: {},
      loading: {},
      search: "",
      secretsStatus: "loading",
      settings: DEFAULT_SETTINGS,
      view: "requests",
      terminalOpen: false,
      terminalShell: null,
      terminalNonce: 0,
      sidebarCollapsed: false,
      variablesOpen: true,
      splitRatio: 0.5,

      activeWorkspace: () =>
        get().workspaces.find((w) => w.id === get().activeWorkspaceId) ?? get().workspaces[0],

      setWorkspace: (id) => set({ activeWorkspaceId: id }),

      addWorkspace: () => {
        const ws: Workspace = { id: uid(), name: translate(get().settings.language, "newWorkspace"), path: "" };
        set((s) => ({ workspaces: [...s.workspaces, ws], activeWorkspaceId: ws.id, view: "workspace" }));
      },

      updateWorkspace: (id, patch) =>
        set((s) => ({ workspaces: s.workspaces.map((w) => (w.id === id ? { ...w, ...patch } : w)) })),

      // Remove o workspace do app (com suas coleções e requisições). A pasta no disco não é tocada.
      removeWorkspace: (id) =>
        set((s) => {
          if (s.workspaces.length < 2) return {};
          const colIds = new Set(s.collections.filter((c) => c.workspaceId === id).map((c) => c.id));
          const reqIds = new Set(s.requests.filter((r) => colIds.has(r.collectionId)).map((r) => r.id));
          const drafts = Object.fromEntries(Object.entries(s.drafts).filter(([k]) => !reqIds.has(k)));
          const openTabs = s.openTabs.filter((t) => !reqIds.has(t));
          const workspaces = s.workspaces.filter((w) => w.id !== id);
          return {
            workspaces,
            activeWorkspaceId: s.activeWorkspaceId === id ? workspaces[0].id : s.activeWorkspaceId,
            collections: s.collections.filter((c) => !colIds.has(c.id)),
            requests: s.requests.filter((r) => !reqIds.has(r.id)),
            drafts,
            openTabs,
            activeTabId: openTabs.includes(s.activeTabId ?? "") ? s.activeTabId : (openTabs[0] ?? null),
          };
        }),

      loadWorkspaceCollections: (wsId, cols, reqs) =>
        set((s) => {
          const oldCols = new Set(s.collections.filter((c) => c.workspaceId === wsId).map((c) => c.id));
          const oldReqs = new Set(s.requests.filter((r) => oldCols.has(r.collectionId)).map((r) => r.id));
          // IDs já usados por outro workspace (ex.: o mesmo repo clonado duas vezes) ganham IDs novos.
          const takenCols = new Set(s.collections.filter((c) => !oldCols.has(c.id)).map((c) => c.id));
          const takenReqs = new Set(s.requests.filter((r) => !oldReqs.has(r.id)).map((r) => r.id));
          const colMap = new Map<string, string>();
          const collections = cols.map((c) => {
            const id = takenCols.has(c.id) || colMap.has(c.id) ? uid() : c.id;
            colMap.set(c.id, id);
            return { ...c, id, workspaceId: wsId };
          });
          const seen = new Set<string>();
          const requests = reqs
            .filter((r) => colMap.has(r.collectionId))
            .map((r) => {
              const id = takenReqs.has(r.id) || seen.has(r.id) ? uid() : r.id;
              seen.add(id);
              return { ...r, id, collectionId: colMap.get(r.collectionId)! };
            });
          const keep = new Set(requests.map((r) => r.id));
          const gone = (id: string) => oldReqs.has(id) && !keep.has(id);
          const drafts = Object.fromEntries(Object.entries(s.drafts).filter(([k]) => !oldReqs.has(k)));
          const openTabs = s.openTabs.filter((t) => !gone(t));
          return {
            collections: [...s.collections.filter((c) => !oldCols.has(c.id)), ...collections],
            requests: [...s.requests.filter((r) => !oldReqs.has(r.id)), ...requests],
            drafts,
            openTabs,
            activeTabId: openTabs.includes(s.activeTabId ?? "") ? s.activeTabId : (openTabs[0] ?? null),
          };
        }),

      setTerminalOpen: (terminalOpen) => set({ terminalOpen }),

      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setVariablesOpen: (variablesOpen) => set({ variablesOpen }),
      setSplitRatio: (r) => set({ splitRatio: Math.min(0.75, Math.max(0.25, r)) }),

      openTerminal: () => set((s) => ({ terminalOpen: true, terminalNonce: s.terminalNonce + 1 })),

      setTerminalShell: (terminalShell) => set({ terminalShell }),

      current: (id) => get().drafts[id] ?? get().requests.find((r) => r.id === id),
      activeEnv: () => get().environments.find((e) => e.id === get().activeEnvId) ?? get().environments[0],

      openRequest: (id) =>
        set((s) => {
          const req = s.requests.find((r) => r.id === id);
          return {
            openTabs: s.openTabs.includes(id) ? s.openTabs : [...s.openTabs, id],
            activeTabId: id,
            view: "requests",
            collections: req
              ? s.collections.map((c) => (c.id === req.collectionId ? { ...c, expanded: true } : c))
              : s.collections,
          };
        }),

      closeTab: (id) =>
        set((s) => {
          const idx = s.openTabs.indexOf(id);
          const openTabs = s.openTabs.filter((t) => t !== id);
          const activeTabId =
            s.activeTabId === id ? (openTabs[Math.min(idx, openTabs.length - 1)] ?? null) : s.activeTabId;
          return { openTabs, activeTabId };
        }),

      closeAll: () => set({ openTabs: [], activeTabId: null }),

      closeOthers: (id) => set({ openTabs: [id], activeTabId: id }),

      closeToRight: (id) =>
        set((s) => {
          const openTabs = s.openTabs.slice(0, s.openTabs.indexOf(id) + 1);
          return { openTabs, activeTabId: openTabs.includes(s.activeTabId ?? "") ? s.activeTabId : id };
        }),

      // Renomear grava direto (no salvo e no rascunho), sem deixar a requisição "não salva".
      renameRequest: (id, name) =>
        set((s) => {
          const n = name.trim();
          if (!n) return {};
          return {
            requests: s.requests.map((r) => (r.id === id ? { ...r, name: n } : r)),
            drafts: s.drafts[id] ? { ...s.drafts, [id]: { ...s.drafts[id], name: n } } : s.drafts,
          };
        }),

      newRequest: (collectionId) => {
        const s = get();
        const inWorkspace = s.collections.filter((c) => c.workspaceId === s.activeWorkspaceId);
        const fromTab = s.current(s.activeTabId ?? "")?.collectionId;
        const colId =
          collectionId ?? (inWorkspace.some((c) => c.id === fromTab) ? fromTab : undefined) ?? inWorkspace[0]?.id;
        if (!colId) return;
        const req: RequestItem = {
          id: uid(),
          collectionId: colId,
          name: translate(s.settings.language, "newRequestName"),
          description: "",
          method: "GET",
          url: "{{base_url}}/",
          params: [],
          headers: [],
          ...EMPTY_BODY,
          auth: { type: "none", token: "", username: "", password: "" },
        };
        set({ requests: [...s.requests, req] });
        get().openRequest(req.id);
      },

      updateDraft: (id, patch) =>
        set((s) => {
          const base = s.current(id);
          if (!base) return {};
          return { drafts: { ...s.drafts, [id]: { ...base, ...patch } } };
        }),

      save: (id) =>
        set((s) => {
          const draft = s.drafts[id];
          if (!draft) return {};
          const { [id]: _, ...rest } = s.drafts;
          return { requests: s.requests.map((r) => (r.id === id ? draft : r)), drafts: rest };
        }),

      saveAll: () =>
        set((s) => ({ requests: s.requests.map((r) => s.drafts[r.id] ?? r), drafts: {} })),

      discard: (id) =>
        set((s) => {
          const { [id]: _, ...rest } = s.drafts;
          return { drafts: rest };
        }),

      duplicate: (id) => {
        const src = get().current(id);
        if (!src) return;
        const copy = { ...structuredClone(src), id: uid(), name: `${src.name} ${translate(get().settings.language, "copySuffix")}` };
        set((s) => {
          const idx = s.requests.findIndex((r) => r.id === id);
          const requests = [...s.requests];
          requests.splice(idx + 1, 0, copy);
          return { requests };
        });
        get().openRequest(copy.id);
      },

      remove: (id) => {
        get().closeTab(id);
        set((s) => {
          const { [id]: _, ...drafts } = s.drafts;
          return { requests: s.requests.filter((r) => r.id !== id), drafts };
        });
      },

      addCollection: () =>
        set((s) => ({
          collections: [
            ...s.collections,
            { id: uid(), workspaceId: s.activeWorkspaceId, name: translate(s.settings.language, "newCollectionName"), expanded: true },
          ],
        })),

      importData: (result) => {
        const s = get();
        const env = s.activeEnv();
        const variables = [...env.variables];
        const rename = new Map<string, string>();
        const added: string[] = [];
        for (const v of result.variables) {
          const existing = variables.find((x) => x.key === v.key);
          if (!existing) {
            // Nomes de credencial já entram como secretos (valor no cofre do sistema).
            variables.push({ ...kv(v.key, v.value, v.description), secret: /token|secret|pass|pwd|api_?key/i.test(v.key) || undefined });
            added.push(v.key);
          } else if (v.value && existing.value !== v.value) {
            // Já existe com outro valor (ex.: base_url de outra API): cria `nome_2` e ajusta as requisições.
            let n = 2;
            while (variables.some((x) => x.key === `${v.key}_${n}`)) n++;
            const key = `${v.key}_${n}`;
            rename.set(v.key, key);
            variables.push(kv(key, v.value, v.description));
            added.push(key);
          }
        }
        const fixVars = <T,>(r: T): T =>
          rename.size
            ? JSON.parse(
                JSON.stringify(r).replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (m, name: string) =>
                  rename.has(name) ? `{{${rename.get(name)}}}` : m,
                ),
              )
            : r;

        const collections: Collection[] = [];
        const requests: RequestItem[] = [];
        result.collections.forEach((c, i) => {
          const col: Collection = { id: uid(), workspaceId: s.activeWorkspaceId, name: c.name, expanded: i === 0 };
          collections.push(col);
          for (const r of c.requests) requests.push({ ...fixVars(r), id: uid(), collectionId: col.id });
        });
        set((st) => ({
          collections: [...st.collections, ...collections],
          requests: [...st.requests, ...requests],
          environments: st.environments.map((e) => (e.id === env.id ? { ...e, variables } : e)),
          view: "requests",
        }));
        if (requests[0]) get().openRequest(requests[0].id);
        return { collections: collections.length, requests: requests.length, variables: added };
      },

      removeCollection: (id) =>
        set((s) => {
          const reqIds = new Set(s.requests.filter((r) => r.collectionId === id).map((r) => r.id));
          const openTabs = s.openTabs.filter((t) => !reqIds.has(t));
          const idx = s.openTabs.indexOf(s.activeTabId ?? "");
          return {
            collections: s.collections.filter((c) => c.id !== id),
            requests: s.requests.filter((r) => !reqIds.has(r.id)),
            drafts: Object.fromEntries(Object.entries(s.drafts).filter(([k]) => !reqIds.has(k))),
            openTabs,
            activeTabId: openTabs.includes(s.activeTabId ?? "")
              ? s.activeTabId
              : (openTabs[Math.min(Math.max(idx, 0), openTabs.length - 1)] ?? null),
          };
        }),

      renameCollection: (id, name) =>
        set((s) => ({ collections: s.collections.map((c) => (c.id === id ? { ...c, name } : c)) })),

      toggleCollection: (id, expanded) =>
        set((s) => ({
          collections: s.collections.map((c) => (c.id === id ? { ...c, expanded: expanded ?? !c.expanded } : c)),
        })),

      setEnv: (id) => set({ activeEnvId: id }),

      updateEnv: (id, patch) =>
        set((s) => ({ environments: s.environments.map((e) => (e.id === id ? { ...e, ...patch } : e)) })),

      setSearch: (search) => set({ search }),

      send: async (id) => {
        const req = get().current(id);
        if (!req || get().loading[id]) return;
        set((s) => ({ loading: { ...s.loading, [id]: true } }));
        let res: ResponseData;
        let cancelled = false;
        try {
          res = await sendRequest(req, get().activeEnv().variables);
        } catch (e) {
          const lang = get().settings.language;
          const raw = e instanceof Error ? e.message : String(e);
          let msg = raw;
          if (e instanceof CancelledError) {
            cancelled = true;
            msg = translate(lang, "errCancelled");
          } else if (e instanceof InvalidUrlError) msg = translate(lang, "errInvalidUrl", { url: e.url });
          else if (e instanceof DOMException && e.name === "TimeoutError")
            msg = translate(lang, "errTimeout", { s: REQUEST_TIMEOUT_S });
          // Códigos enviados pelo Rust (src-tauri/src/lib.rs).
          else if (raw.startsWith("timeout:")) msg = translate(lang, "errTimeout", { s: raw.split(":")[1] });
          else if (e instanceof FileInBrowserError) msg = translate(lang, "errFileBrowser");
          else if (raw.startsWith("file_not_found:")) msg = translate(lang, "errFileNotFound", { path: raw.slice(15) });
          else if (raw.startsWith("file_too_large:")) {
            const [, bytes, ...path] = raw.split(":");
            msg = translate(lang, "errFileTooLarge", { path: path.join(":"), mb: Math.round(Number(bytes) / 1024 / 1024) });
          } else if (raw.startsWith("too_large:"))
            msg = translate(lang, "errTooLarge", { mb: Math.round(Number(raw.split(":")[1]) / 1024 / 1024) });
          res = { status: 0, statusText: "", headers: [], body: "", timeMs: 0, size: 0, error: msg };
        }
        const entry: HistoryEntry = {
          id: uid(),
          requestId: id,
          method: req.method,
          name: req.name,
          url: req.url,
          status: res.status,
          timeMs: res.timeMs,
          at: Date.now(),
        };
        set((s) => ({
          responses: { ...s.responses, [id]: res },
          loading: { ...s.loading, [id]: false },
          // Requisições canceladas não entram no histórico.
          history: cancelled ? s.history : [entry, ...s.history].slice(0, 50),
        }));
      },

      cancel: (id) => cancelRequest(id),

      clearHistory: () => set({ history: [] }),

      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

      setView: (view) => set({ view }),

      resetData: () => set((s) => ({ ...seedData(s.settings.language), responses: {}, loading: {}, view: "requests" })),
    }),
    {
      name: "reqlab-store",
      version: 4,
      // v1 usava dummyjson.com — troca pelos exemplos da Fake Store API.
      migrate: (persisted, version) => {
        let old = (persisted ?? {}) as Record<string, unknown>;
        if (version < 2) return { ...old, ...seedData(), settings: DEFAULT_SETTINGS };
        if (version < 4) {
          // v4: tipos de corpo. Requisições antigas sempre enviavam o corpo como JSON.
          const fill = (r: RequestItem): RequestItem => ({ ...EMPTY_BODY, ...r });
          old = {
            ...old,
            requests: ((old.requests as RequestItem[] | undefined) ?? []).map(fill),
            drafts: Object.fromEntries(
              Object.entries((old.drafts as Record<string, RequestItem> | undefined) ?? {}).map(([k, r]) => [k, fill(r)]),
            ),
          };
        }
        if (version < 3) {
          // v3: workspaces. As coleções existentes vão para o workspace padrão.
          const lang = (old.settings as Settings | undefined)?.language ?? "en";
          const collections = ((old.collections as Collection[] | undefined) ?? []).map((c) => ({
            ...c,
            workspaceId: DEFAULT_WORKSPACE_ID,
          }));
          return { ...old, collections, workspaces: seedWorkspaces(translate(lang, "myWorkspace")), activeWorkspaceId: DEFAULT_WORKSPACE_ID };
        }
        return old;
      },
      partialize: (s) => ({
        workspaces: s.workspaces,
        activeWorkspaceId: s.activeWorkspaceId,
        terminalOpen: s.terminalOpen,
        terminalShell: s.terminalShell,
        sidebarCollapsed: s.sidebarCollapsed,
        variablesOpen: s.variablesOpen,
        splitRatio: s.splitRatio,
        collections: s.collections,
        requests: s.requests,
        drafts: s.drafts,
        openTabs: s.openTabs,
        activeTabId: s.activeTabId,
        // Valores secretos ficam no cofre do sistema (src/lib/secrets.ts), nunca no localStorage.
        environments: s.environments.map((e) => ({
          ...e,
          variables: e.variables.map((v) => (v.secret ? { ...v, value: "" } : v)),
        })),
        activeEnvId: s.activeEnvId,
        history: s.history,
        settings: s.settings,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        return { ...current, ...p, settings: { ...DEFAULT_SETTINGS, ...p.settings } };
      },
    },
  ),
);

/** Requisição atual (rascunho, se houver) — reativa. */
export const useRequest = (id: string | null) =>
  useStore((s) => (id ? (s.drafts[id] ?? s.requests.find((r) => r.id === id)) : undefined));
