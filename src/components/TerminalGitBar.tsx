import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpFromLine, GitBranch, GitCommitHorizontal, Plus, RefreshCw } from "lucide-react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { cx } from "../lib/util";
import { git, shellQuote } from "../lib/native";
import { syncWorkspacesNow } from "../lib/workspaceSync";

/** Monta a linha de comando para o shell do terminal que vai executá-la. */
export type CommandBuilder = (shellId: string) => string;

const VALID_BRANCH = /^(?!-)(?!.*\.\.)[\w./-]+$/;

/**
 * Atalhos de Git à esquerda do terminal. Os comandos são digitados no terminal ativo
 * (a saída aparece ali e pedidos de login do `push` podem ser respondidos normalmente).
 */
export function TerminalGitBar({ exec }: { exec: (build: CommandBuilder) => void }) {
  const t = useT();
  const path = useStore((s) => s.activeWorkspace().path.trim());
  const [message, setMessage] = useState("");
  const [branch, setBranch] = useState("");
  const [branches, setBranches] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const branchTouched = useRef(false);
  const messageRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    if (!path) {
      setBranches([]);
      setCurrent(null);
      return;
    }
    setLoading(true);
    try {
      const r = await git.branches(path);
      setBranches(r.branches);
      setCurrent(r.current);
      if (!branchTouched.current) setBranch(r.current ?? "");
    } catch {
      setBranches([]);
      setCurrent(null);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    branchTouched.current = false;
    refresh();
  }, [refresh]);

  // Prefixo `git -C <pasta do workspace>`: o comando vale para o repo do workspace mesmo após um `cd`.
  // No WSL o caminho do Windows não serve; lá o terminal já abre na pasta do workspace.
  const gitCmd = (shellId: string) => (path && shellId !== "wsl" ? `git -C ${shellQuote(shellId, path)}` : "git");

  const run = (build: CommandBuilder, refreshAfter = false) => {
    exec(build);
    if (refreshAfter) setTimeout(refresh, 1500);
  };

  const commit = () => {
    const msg = message.trim();
    if (!msg) return messageRef.current?.focus();
    run((sh) => `${gitCmd(sh)} commit -m ${shellQuote(sh, msg)}`, true);
    setMessage("");
  };

  const target = branch.trim();
  const branchOk = VALID_BRANCH.test(target);

  const item =
    "flex h-7 w-full items-center gap-2 rounded-md border border-line-strong bg-panel px-2 text-left font-mono text-[11.5px] text-fg/90 transition-colors hover:border-accent/50 hover:text-fg disabled:opacity-50 disabled:hover:border-line-strong";
  const field =
    "h-7 w-full min-w-0 rounded-md border border-line-strong bg-panel-2 px-2 font-mono text-[11.5px] text-fg outline-none placeholder:text-dim focus:border-accent/60";

  return (
    <aside className="flex w-[220px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-line px-3 py-2.5 text-[12px]">
      <div className="flex items-center gap-1.5 text-[10.5px] font-medium tracking-[0.14em] text-muted">
        <GitBranch size={12} />
        GIT
        <span className="ml-1 truncate font-mono tracking-normal normal-case text-dim" title={path || undefined}>
          {current ? `⎇ ${current}` : path ? "" : t("gitBarNoFolder")}
        </span>
        <button onClick={refresh} className="ml-auto text-dim hover:text-fg" title={t("refresh")}>
          <RefreshCw size={11} className={cx(loading && "animate-spin")} />
        </button>
      </div>

      {/* 1. git add . */}
      <button
        className={item}
        // Antes do add, grava coleções e doc/ pendentes para entrarem no mesmo commit.
        onClick={() => syncWorkspacesNow().finally(() => run((sh) => `${gitCmd(sh)} add .`))}
        title={t("gitAddHint")}
      >
        <Plus size={13} className="shrink-0 text-accent-soft" /> git add .
      </button>

      {/* 2. git commit -m "<mensagem>" */}
      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
      >
        <input
          ref={messageRef}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("commitMessagePh")}
          spellCheck={false}
          className={field}
        />
        <button type="submit" className={item} disabled={!message.trim()} title={t("commitHint")}>
          <GitCommitHorizontal size={13} className="shrink-0 text-accent-soft" /> git commit -m
        </button>
      </form>

      {/* 3. git push / git push -u origin <branch> */}
      <div className="space-y-1.5">
        <button className={item} onClick={() => run((sh) => `${gitCmd(sh)} push`, true)} title={t("pushHint")}>
          <ArrowUpFromLine size={13} className="shrink-0 text-accent-soft" /> git push
        </button>
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 font-mono text-[11px] text-dim">origin</span>
          <input
            value={branch}
            onChange={(e) => {
              branchTouched.current = true;
              setBranch(e.target.value);
            }}
            list="reqlab-git-branches"
            placeholder="main"
            spellCheck={false}
            className={cx(field, target && !branchOk && "border-rose-500/60")}
          />
          <datalist id="reqlab-git-branches">
            {branches.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
        <button
          className={item}
          disabled={!branchOk}
          onClick={() => run((sh) => `${gitCmd(sh)} push -u origin ${shellQuote(sh, target)}`, true)}
          title={t("pushUpstreamHint")}
        >
          <ArrowUpFromLine size={13} className="shrink-0 text-accent-soft" />
          <span className="truncate">push -u origin {target || "…"}</span>
        </button>
      </div>
    </aside>
  );
}
