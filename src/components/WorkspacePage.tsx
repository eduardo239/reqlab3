import { useCallback, useEffect, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  Briefcase,
  Check,
  CircleAlert,
  FolderOpen,
  GitBranch,
  GitFork,
  Download,
  FolderSync,
  Link2,
  LoaderCircle,
  RefreshCw,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import { useStore } from "../store";
import { useT, type TKey } from "../i18n";
import { cx } from "../lib/util";
import { git, joinPath, repoName, type GitStatus } from "../lib/native";
import { parseFiles, readCollectionFiles } from "../lib/workspaceFiles";
import { requestWorkspaceSync } from "../lib/workspaceSync";
import { Section } from "./SettingsPage";

/** Códigos de erro enviados por src-tauri/src/git.rs. */
const ERRORS: Record<string, TKey> = {
  git_missing: "gitMissing",
  invalid_path: "errInvalidPath",
  invalid_url: "errRepoUrl",
  already_repo: "errAlreadyRepo",
  dir_not_empty: "errDirNotEmpty",
};

function Block({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <div className="border-b border-line px-5 py-5 compact:py-3.5 last:border-b-0">
      <div className="flex items-start gap-4">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line-strong text-muted">{icon}</div>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium">{title}</div>
          <div className="mt-0.5 text-[13px] text-muted">{hint}</div>
          <div className="mt-3">{children}</div>
        </div>
      </div>
    </div>
  );
}

const input =
  "h-9 compact:h-8 min-w-0 flex-1 rounded-lg border border-line-strong bg-panel-2 px-3 font-mono text-[12.5px] text-fg outline-none placeholder:text-dim focus:border-accent/60";

export function WorkspacePage() {
  const t = useT();
  const ws = useStore((s) => s.activeWorkspace());
  const count = useStore((s) => s.workspaces.length);
  const update = useStore((s) => s.updateWorkspace);
  const remove = useStore((s) => s.removeWorkspace);
  const openTerminal = useStore((s) => s.openTerminal);
  const loadCollections = useStore((s) => s.loadWorkspaceCollections);
  const hasCollections = useStore((s) => s.collections.some((c) => c.workspaceId === s.activeWorkspaceId));
  const desktop = isTauri();

  const [status, setStatus] = useState<GitStatus | null>(null);
  const [busy, setBusy] = useState<null | "status" | "init" | "clone" | "remote" | "load">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [scaffold, setScaffold] = useState(true);
  const [cloneUrl, setCloneUrl] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");

  const path = ws.path.trim();

  const refresh = useCallback(async () => {
    if (!desktop || !path) return setStatus(null);
    setBusy("status");
    try {
      const st = await git.status(path);
      setStatus(st);
      setRemoteUrl(st.remote ?? "");
    } catch {
      setStatus(null);
    } finally {
      setBusy(null);
    }
  }, [desktop, path]);

  useEffect(() => {
    setMsg(null);
    const id = setTimeout(refresh, 300); // espera o usuário parar de digitar o caminho
    return () => clearTimeout(id);
  }, [refresh, ws.id]);

  const run = async (kind: "init" | "clone" | "remote" | "load", fn: () => Promise<string | void>, done: TKey) => {
    setBusy(kind);
    setMsg(null);
    try {
      const extra = await fn();
      setMsg({ ok: true, text: extra ? `${t(done)} ${extra}` : t(done) });
      await refresh();
      requestWorkspaceSync();
    } catch (e) {
      const raw = String(e);
      setMsg({ ok: false, text: ERRORS[raw] ? t(ERRORS[raw]) : raw });
    } finally {
      setBusy((b) => (b === kind ? null : b));
    }
  };

  const browse = async () => {
    const dir = await openDialog({ directory: true, multiple: false, defaultPath: path || undefined });
    if (typeof dir === "string") update(ws.id, { path: dir });
    return typeof dir === "string" ? dir : null;
  };

  /** Lê reqlab/collections/*.json e substitui as coleções deste workspace. */
  const loadFromFolder = async (target: string): Promise<string> => {
    const files = await readCollectionFiles(target);
    const { collections, requests, skipped } = parseFiles(files, ws.id);
    if (!collections.length) return t("collectionsNoneOnDisk");
    loadCollections(ws.id, collections, requests);
    const text = t("collectionsLoaded", { n: collections.length, r: requests.length });
    return skipped.length ? `${text} ${t("collectionsSkipped", { files: skipped.join(", ") })}` : text;
  };

  const clone = async () => {
    const url = cloneUrl.trim();
    let target = path;
    // Sem pasta definida: escolhe onde clonar e usa o nome do repositório como subpasta.
    if (!target) {
      const parent = await openDialog({ directory: true, multiple: false });
      if (typeof parent !== "string") return;
      target = joinPath(parent, repoName(url) || "repo");
      update(ws.id, { path: target });
    }
    await run(
      "clone",
      async () => {
        await git.clone(url, target);
        // Se o repositório já tem coleções do ReqLab, carrega (pedindo confirmação se for substituir algo).
        const files = await readCollectionFiles(target).catch(() => []);
        if (files.length && (!hasCollections || confirm(t("collectionsLoadConfirm")))) return loadFromFolder(target);
      },
      "gitCloneDone",
    );
    setCloneUrl("");
  };

  const isRepo = !!status?.isRepo;
  const gitReady = desktop && !!status?.installed;

  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-9 pt-8 pb-10 compact:pt-5">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Briefcase size={14} /> {t("workspaceSettings")}
        </div>
        <input
          value={ws.name}
          onChange={(e) => update(ws.id, { name: e.target.value })}
          onBlur={(e) => !e.target.value.trim() && update(ws.id, { name: t("myWorkspace") })}
          className="mt-3 w-full bg-transparent text-[38px] compact:text-[26px] leading-tight font-bold tracking-[-0.03em] outline-none"
        />
        <p className="mt-1.5 text-[14px] text-muted">{t("workspaceSubtitle")}</p>

        <div className="mt-8 compact:mt-5 space-y-8 compact:space-y-5">
          <Section title={t("folder")}>
            <Block icon={<FolderOpen size={16} />} title={t("folder")} hint={t("folderHint")}>
              <div className="flex gap-2">
                <input
                  value={ws.path}
                  onChange={(e) => update(ws.id, { path: e.target.value })}
                  placeholder={t("folderPh")}
                  spellCheck={false}
                  className={input}
                />
                {desktop && (
                  <button className="btn" onClick={browse}>
                    {t("browse")}
                  </button>
                )}
                {desktop && (
                  <button className="btn" onClick={openTerminal} title={t("openTerminalHere")}>
                    <SquareTerminal size={15} /> {t("terminal")}
                  </button>
                )}
              </div>
            </Block>
          </Section>

          <Section title="Git">
            {/* Estado do repositório */}
            <div className="flex items-center gap-3 border-b border-line px-5 py-4 text-[13px]">
              <GitBranch size={16} className="shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                {!desktop ? (
                  <span className="text-muted">{t("desktopOnly")}</span>
                ) : !path ? (
                  <span className="text-muted">{t("gitNoFolder")}</span>
                ) : !status ? (
                  <span className="text-muted">…</span>
                ) : !status.installed ? (
                  <span className="text-amber-400">{t("gitMissing")}</span>
                ) : !status.exists ? (
                  <span className="text-muted">{t("gitFolderMissing")}</span>
                ) : !status.isRepo ? (
                  <span className="text-muted">{t("gitNotRepo")}</span>
                ) : (
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-accent-soft">{t("gitRepo")}</span>
                    {status.branch && <span className="font-mono text-[12px] text-fg/90">⎇ {status.branch}</span>}
                    <span className="text-muted">{status.changes ? t("gitChanges", { n: status.changes }) : t("gitClean")}</span>
                    <span className="truncate font-mono text-[12px] text-muted">{status.remote ?? t("remoteNone")}</span>
                  </span>
                )}
              </div>
              {desktop && path && (
                <button onClick={refresh} className="text-muted hover:text-fg" title={t("refresh")}>
                  <RefreshCw size={14} className={cx(busy === "status" && "animate-spin")} />
                </button>
              )}
            </div>

            {!isRepo && (
              <>
                <Block icon={<GitFork size={16} />} title={t("gitInit")} hint={t("gitInitHint")}>
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      className="btn"
                      disabled={!gitReady || !path || !!busy}
                      onClick={() => run("init", () => git.init(path, ws.name, scaffold), "gitInitDone")}
                    >
                      {busy === "init" ? <LoaderCircle size={15} className="animate-spin" /> : <GitFork size={15} />}
                      {t("gitInitBtn")}
                    </button>
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted">
                      <input
                        type="checkbox"
                        checked={scaffold}
                        onChange={(e) => setScaffold(e.target.checked)}
                        className="accent-[var(--color-accent)]"
                      />
                      {t("gitScaffold")}
                    </label>
                  </div>
                </Block>

                <Block icon={<Download size={16} />} title={t("gitClone")} hint={t("gitCloneHint")}>
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (cloneUrl.trim()) clone();
                    }}
                  >
                    <input
                      value={cloneUrl}
                      onChange={(e) => setCloneUrl(e.target.value)}
                      placeholder="https://github.com/user/repo.git"
                      spellCheck={false}
                      className={input}
                    />
                    <button type="submit" className="btn" disabled={!desktop || !cloneUrl.trim() || !!busy || (!!path && !!status && !gitReady)}>
                      {busy === "clone" ? <LoaderCircle size={15} className="animate-spin" /> : <Download size={15} />}
                      {busy === "clone" ? t("cloning") : t("gitCloneBtn")}
                    </button>
                  </form>
                </Block>
              </>
            )}

            {isRepo && (
              <Block icon={<FolderSync size={16} />} title={t("collectionsInRepo")} hint={t("collectionsInRepoHint")}>
                <div className="flex flex-wrap items-center gap-3">
                  <code className="rounded-md border border-line bg-panel-2 px-2 py-1 font-mono text-[12px] text-accent-soft">
                    reqlab/collections/*.json
                  </code>
                  <button
                    className="btn"
                    disabled={!!busy}
                    onClick={() =>
                      (!hasCollections || confirm(t("collectionsLoadConfirm"))) &&
                      run("load", () => loadFromFolder(path), "collectionsLoadDone")
                    }
                  >
                    {busy === "load" ? <LoaderCircle size={15} className="animate-spin" /> : <FolderSync size={15} />}
                    {t("collectionsLoad")}
                  </button>
                </div>
              </Block>
            )}

            {isRepo && (
              <Block icon={<Link2 size={16} />} title={t("remoteOrigin")} hint={t("remoteHint")}>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run("remote", () => git.setRemote(path, remoteUrl), "remoteDone");
                  }}
                >
                  <input
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="https://github.com/user/repo.git"
                    spellCheck={false}
                    className={input}
                  />
                  <button
                    type="submit"
                    className="btn"
                    disabled={!remoteUrl.trim() || remoteUrl.trim() === status?.remote || !!busy}
                  >
                    {busy === "remote" ? <LoaderCircle size={15} className="animate-spin" /> : <Link2 size={15} />}
                    {status?.remote ? t("remoteUpdate") : t("remoteAdd")}
                  </button>
                </form>
              </Block>
            )}

            {msg && (
              <div
                className={cx(
                  "flex items-start gap-2 border-t border-line px-5 py-3 text-[13px] whitespace-pre-wrap",
                  msg.ok ? "text-accent-soft" : "text-rose-400",
                )}
              >
                {msg.ok ? <Check size={15} className="mt-0.5 shrink-0" /> : <CircleAlert size={15} className="mt-0.5 shrink-0" />}
                <span className="min-w-0 font-mono text-[12px] break-words">{msg.text}</span>
              </div>
            )}
          </Section>

          {count > 1 && (
            <Section title={t("data")}>
              <div className="flex items-center gap-4 px-5 py-5 compact:py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium">{t("removeWorkspace")}</div>
                  <div className="mt-0.5 text-[13px] text-muted">{t("removeWorkspaceHint")}</div>
                </div>
                <button
                  className="btn text-rose-400 hover:!border-rose-500/60"
                  onClick={() => confirm(t("removeWorkspaceConfirm", { name: ws.name })) && remove(ws.id)}
                >
                  <Trash2 size={15} /> {t("delete")}
                </button>
              </div>
            </Section>
          )}
        </div>
      </div>
    </main>
  );
}
