import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";

/** Abre o seletor de arquivo do sistema e devolve o caminho escolhido (null se cancelar ou fora do app). */
export async function pickFile(): Promise<string | null> {
  if (!isTauri()) return null;
  const path = await openDialog({ multiple: false, directory: false });
  return typeof path === "string" ? path : null;
}

// Ponte com os comandos Rust de src-tauri/src/terminal.rs e src-tauri/src/git.rs.

export interface ShellInfo {
  id: string;
  name: string;
  path: string;
  isDefault: boolean;
}

export type TermEvent = { type: "data"; data: string } | { type: "exit" };

export const terminal = {
  shells: () => invoke<ShellInfo[]>("terminal_shells"),
  spawn: (shell: string, cwd: string | undefined, cols: number, rows: number, onEvent: (e: TermEvent) => void) => {
    const channel = new Channel<TermEvent>();
    channel.onmessage = onEvent;
    return invoke<number>("terminal_spawn", { shell, cwd: cwd || null, cols, rows, onEvent: channel });
  },
  write: (id: number, data: string) => invoke<void>("terminal_write", { id, data }),
  resize: (id: number, cols: number, rows: number) => invoke<void>("terminal_resize", { id, cols, rows }),
  kill: (id: number) => invoke<void>("terminal_kill", { id }),
};

export interface GitStatus {
  installed: boolean;
  exists: boolean;
  isRepo: boolean;
  branch: string | null;
  remote: string | null;
  changes: number;
}

export const git = {
  status: (path: string) => invoke<GitStatus>("git_status", { path }),
  init: (path: string, name: string, scaffold: boolean) => invoke<void>("git_init", { path, name, scaffold }),
  clone: (url: string, path: string) => invoke<void>("git_clone", { url, path }),
  setRemote: (path: string, url: string) => invoke<void>("git_set_remote", { path, url }),
  branches: (path: string) => invoke<{ current: string | null; branches: string[] }>("git_branches", { path }),
};

/** "https://github.com/dono/meu-repo.git" → "meu-repo" */
export function repoName(url: string) {
  const last = url.trim().replace(/\/+$/, "").split(/[/:]/).pop() ?? "";
  return last.replace(/\.git$/i, "");
}

/** Junta pasta + nome usando o separador que a pasta já usa (Windows ou Unix). */
export function joinPath(dir: string, name: string) {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir.replace(/[\\/]+$/, "") + sep + name;
}

/** Coloca um argumento entre aspas no formato do shell do terminal (sem quebras de linha). */
export function shellQuote(shellId: string, value: string) {
  const v = value.replace(/[\r\n]+/g, " ");
  if (shellId === "cmd") return `"${v.replace(/"/g, '\\"')}"`;
  if (shellId === "pwsh" || shellId === "powershell") return `'${v.replace(/'/g, "''")}'`;
  return `'${v.replace(/'/g, `'\\''`)}'`;
}
