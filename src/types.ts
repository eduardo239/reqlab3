export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export const METHODS: Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export interface KV {
  id: string;
  enabled: boolean;
  key: string;
  value: string;
  description: string;
}

export type AuthType = "none" | "bearer" | "basic";

export interface Auth {
  type: AuthType;
  token: string;
  username: string;
  password: string;
}

export interface RequestItem {
  id: string;
  collectionId: string;
  name: string;
  description: string;
  method: Method;
  url: string;
  params: KV[];
  headers: KV[];
  body: string;
  auth: Auth;
}

export interface Collection {
  id: string;
  workspaceId: string;
  name: string;
  expanded: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  /** Pasta no disco (absoluta) — usada pelo Git e como diretório inicial do terminal. */
  path: string;
}

export interface Environment {
  id: string;
  name: string;
  variables: KV[];
}

export interface ResponseData {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
  timeMs: number;
  size: number;
  error?: string;
}

export interface HistoryEntry {
  id: string;
  requestId: string;
  method: Method;
  name: string;
  url: string;
  status: number;
  timeMs: number;
  at: number;
}
