import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Collection, Environment, HistoryEntry, RequestItem, ResponseData } from "./types";
import { seedCollections, seedEnvironments, seedRequests } from "./lib/seed";
import { InvalidUrlError, REQUEST_TIMEOUT_S, sendRequest } from "./lib/http";
import { uid } from "./lib/util";
import { translate, type Language } from "./i18n";

export interface Settings {
  compact: boolean;
  rounded: boolean;
  accent: string;
  language: Language;
}

export const DEFAULT_SETTINGS: Settings = { compact: false, rounded: true, accent: "#22c55e", language: "en" };

export type View = "requests" | "settings";

const seedData = () => ({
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
  settings: Settings;
  view: View;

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
  renameCollection: (id: string, name: string) => void;
  toggleCollection: (id: string, expanded?: boolean) => void;
  setEnv: (id: string) => void;
  updateEnv: (id: string, patch: Partial<Environment>) => void;
  setSearch: (s: string) => void;
  send: (id: string) => Promise<void>;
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
      settings: DEFAULT_SETTINGS,
      view: "requests",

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
        const colId = collectionId ?? s.current(s.activeTabId ?? "")?.collectionId ?? s.collections[0]?.id;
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
          body: "",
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
        set((s) => ({ collections: [...s.collections, { id: uid(), name: translate(s.settings.language, "newCollectionName"), expanded: true }] })),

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
        try {
          res = await sendRequest(req, get().activeEnv().variables);
        } catch (e) {
          const lang = get().settings.language;
          const raw = e instanceof Error ? e.message : String(e);
          let msg = raw;
          if (e instanceof InvalidUrlError) msg = translate(lang, "errInvalidUrl", { url: e.url });
          else if (e instanceof DOMException && e.name === "TimeoutError")
            msg = translate(lang, "errTimeout", { s: REQUEST_TIMEOUT_S });
          // Códigos enviados pelo Rust (src-tauri/src/lib.rs).
          else if (raw.startsWith("timeout:")) msg = translate(lang, "errTimeout", { s: raw.split(":")[1] });
          else if (raw.startsWith("too_large:"))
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
          history: [entry, ...s.history].slice(0, 50),
        }));
      },

      clearHistory: () => set({ history: [] }),

      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

      setView: (view) => set({ view }),

      resetData: () => set({ ...seedData(), responses: {}, loading: {}, view: "requests" }),
    }),
    {
      name: "reqlab-store",
      version: 2,
      // v1 usava dummyjson.com — troca pelos exemplos da Fake Store API.
      migrate: (persisted, version) => {
        const old = (persisted ?? {}) as Record<string, unknown>;
        if (version < 2) return { ...old, ...seedData(), settings: DEFAULT_SETTINGS };
        return old;
      },
      partialize: (s) => ({
        collections: s.collections,
        requests: s.requests,
        drafts: s.drafts,
        openTabs: s.openTabs,
        activeTabId: s.activeTabId,
        environments: s.environments,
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
