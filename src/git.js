import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Repositories are untrusted input. These settings stop a folder inside one from
// posing as a repository with its own config, which could run programs, and keep
// personal settings from changing what git prints.
const SAFE = ['safe.bareRepository=explicit', 'core.fsmonitor=false', 'log.showSignature=false', 'log.showRoot=true', 'log.diffMerges=off'].flatMap((c) => ['-c', c]);
export const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[k];

/**
 * Folders to look for git in. npx puts node_modules/.bin of the current folder
 * first, and a repository can commit a program there, so those are left out.
 */
export const safePath = (value, p = path) => value.split(p.delimiter).map((d) => d.replace(/^"|"$/g, ''))
  .filter((d) => p.isAbsolute(d) && !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(d));
const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const folders = safePath(env[pathKey] ?? '');
env[pathKey] = folders.join(path.delimiter);
// Windows looks in the current folder before PATH, so a git.exe in the repository would run. Name the real one in full.
const GIT = process.platform === 'win32' ? folders.map((d) => path.join(d, 'git.exe')).find((f) => existsSync(f)) ?? path.resolve('/', 'git-not-found') : 'git';

export const run = (cwd, ...args) =>
  execFileSync(GIT, [...SAFE, ...args], { cwd, env, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });

// Generated or vendored files change constantly without anyone editing them.
const NOISE = [
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|go\.sum|flake\.lock)$/,
  /(^|\/)(node_modules|vendor|third_party|bower_components)\//,
  /\.min\.(js|css)$/, /\.map$/, /\.snap$/,
];
export const isNoise = (file) => NOISE.some((re) => re.test(file));

/** Turn "owner/repo" or a clone URL into a URL, or null when it is neither. */
export function remoteUrl(target) {
  // Addresses copied from the browser, such as github.com/owner/repo/tree/main.
  const page = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+\/[\w.-]+)(?:[/?#].*)?$/.exec(target);
  if (page) return `https://github.com/${page[1].replace(/\.git$/, '')}.git`;
  if (/^(https?|ssh|git):\/\/[^\s]+$/.test(target) || /^git@[\w.-]+:[^\s]+$/.test(target)) return target;
  if (/^[A-Za-z0-9][\w-]*\/[\w.-]+$/.test(target)) return `https://github.com/${target}.git`;
  return null;
}

const NO_GIT = 'git was not found. Install it from https://git-scm.com and try again.';

/** Clone history only (no file contents). Returns the directory and a cleanup function. */
export function cloneHistory(url) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitsky-'));
  // On Windows a virus scanner can still hold a file open. A leftover folder must not lose the finished map.
  const cleanup = () => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the system clears it */ } };
  try {
    run(tmpdir(), 'clone', '--quiet', '--filter=blob:none', '--no-checkout', '--single-branch', '--', url, dir);
  } catch (e) {
    cleanup();
    if (e.code === 'ENOENT') throw new Error(NO_GIT);
    const said = String(e.stderr || e.message).trim();
    const hint = /not found|could not read Username|Authentication failed/i.test(said) ? 'It does not exist or is private. Check the spelling, or clone it yourself and run gitsky inside.' : said;
    throw new Error(`Could not read ${withoutSecrets(url)}\n${hint}`);
  }
  return { dir, cleanup };
}

export function openRepo(target) {
  if (existsSync(target)) {
    try {
      const dir = run(target, 'rev-parse', '--show-toplevel').trim();
      // safe.bareRepository needs git 2.38. Older versions accept a posing folder, but it cannot contain .git.
      if (!existsSync(path.join(dir, '.git'))) throw new Error(`${dir} has no .git folder of its own.`);
      return { dir, cleanup() {}, name: null };
    } catch (e) {
      if (e.code === 'ENOENT') throw new Error(NO_GIT);
      const said = String(e.stderr || '').trim();
      throw new Error(/not a git repository/.test(said) || !said ? `${path.resolve(target)} is not inside a git repository.` : said);
    }
  }
  const url = remoteUrl(target);
  if (!url) throw new Error(`"${target}" is not a folder, an owner/repo name or a git URL.`);
  return { ...cloneHistory(url), name: nameFromUrl(url) };
}

// Remote addresses can carry a user name, password or token.
const withoutSecrets = (url) => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, '$1').replace(/[?#].*$/, '');
export const nameFromUrl = (url) => withoutSecrets(url).replace(/\/+$/, '').replace(/\.git$/, '').split(/[\\/:]+/).slice(-2).join('/');

function repoName(dir) {
  try {
    return nameFromUrl(run(dir, 'config', '--get', 'remote.origin.url').trim());
  } catch {
    return path.basename(dir);
  }
}

/** A few broken clocks (1970, 2096) would squeeze the real history into a sliver, so pull far outliers in. */
function repairDates(commits) {
  const sorted = commits.map((c) => c.t).sort((a, b) => a - b), n = sorted.length;
  const lo = sorted[Math.floor(n * 0.02)], hi = sorted[Math.ceil(n * 0.98) - 1];
  const now = Math.floor(Date.now() / 1000) + 86400, slack = Math.max((hi - lo) * 2, 5 * 365 * 86400);
  const good = sorted.filter((t) => t >= lo - slack && t <= Math.min(hi + slack, now));
  if (!good.length) return;
  const min = good[0], max = good[good.length - 1];
  for (const c of commits) c.t = Math.min(max, Math.max(min, c.t));
}

/**
 * Credit each change to the name the file has today. `log` is newest first.
 * When another repository was merged in, its history has its own files: its
 * README is not this README. Such histories keep a separate set of names.
 * `movedBy(merge, parent)` lists the files that the merge itself moved.
 */
export function followNames(log, alive, movedBy = () => []) {
  const byId = new Map(log.map((c) => [c.id, c]));
  // Main history: everything built on the oldest commit of the first-parent line.
  let root = log[0];
  while (byId.has(root?.parents[0])) root = byId.get(root.parents[0]);
  if (root) root.main = true;
  for (let i = log.length - 1; i >= 0; i--) {
    const c = log[i];
    if (c.parents.some((p) => byId.get(p)?.main)) c.main = true;
    // Whether its first commit was read. If not, it may just be a branch cut short by the commit limit.
    c.whole = !c.parents.length || c.parents.some((p) => byId.get(p)?.whole);
  }

  // `names` maps an old name to today's. `lost` holds changes to names that lead nowhere yet.
  const line = (names) => ({ names: new Map(names), added: new Set(), lost: new Map() });
  const main = line();
  const commits = [];
  for (const c of log) {
    c.line ??= c.main ? main : line(main.names);
    for (const p of c.parents) {
      const q = byId.get(p);
      if (!q || q.main || q.line) continue;
      if (!c.main) { q.line = c.line; continue; }
      // What a merge brings in starts from the names in use at the merge.
      q.line = line(main.names);
      if (q.whole) for (const [a, b] of movedBy(c, p)) q.line.names.set(a, main.names.has(b) ? main.names.get(b) : b);
    }
    if (c.parents.length > 1) continue;
    const { names, added, lost } = c.line;
    const files = new Set();
    for (const [kind, a, b] of c.changes) {
      const file = names.has(b) ? names.get(b) : b;
      if (alive.has(file)) files.add(file);
      // Perhaps another branch had already renamed it. That rename comes later in this loop.
      else if (!names.has(b)) { if (!lost.has(b)) lost.set(b, []); lost.get(b).push(files); }
      // Going back in time: before a rename, the old name is this file and the
      // new name was some other file. Before a file was added, a name we were
      // following belonged to some other file too.
      if (kind === 'R') {
        names.set(b, null); lost.delete(b);
        // A rename that a merge threw away does not end the file's history. In a
        // merged-in repository, though, the old name was never ours.
        const kept = c.main && (names.has(a) ? alive.has(names.get(a)) : alive.has(a) && !added.has(a));
        if (alive.has(file) || !kept) names.set(a, file);
        if (alive.has(file)) for (const f of lost.get(a) ?? []) f.add(file);
        lost.delete(a);
      } else if (kind === 'A') {
        if (names.has(a)) names.set(a, null);
        added.add(a); lost.delete(a);
      }
    }
    commits.push({ t: c.t, files });
  }
  return commits;
}

/**
 * Read the history newest-first, following renames, so every change is
 * credited to the name the file has today.
 */
export async function readHistory(dir, { name, maxCommits = 50000, rev = 'HEAD' } = {}) {
  try {
    rev = run(dir, 'rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`).trim();
  } catch {
    throw new Error(rev === 'HEAD' ? 'This repository has no commits yet.' : `"${rev}" is not a commit or branch in this repository.`);
  }
  const shallow = run(dir, 'rev-parse', '--is-shallow-repository').trim() === 'true';
  let partial = false;
  try { partial = run(dir, 'config', '--get', 'remote.origin.promisor').trim() === 'true'; } catch { /* full clone */ }

  const alive = new Set(run(dir, 'ls-tree', '-r', '-z', '--name-only', rev).split('\0').filter((f) => f && !isNoise(f)));
  // In a history-only clone, comparing contents would download every old file,
  // so only exact renames are followed there.
  // Everything is NUL-separated, so file names may contain any character.
  const child = spawn(GIT, [...SAFE, 'log', '-z', '--name-status', partial ? '-M100%' : '-M',
    '--format=%x1e%ct %H %P', rev], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const done = new Promise((res, rej) => { child.on('error', rej); child.on('close', res); });

  const log = [];
  let current = null, status = null, from = null, ordinary = 0, truncated = false;
  const take = (raw) => {
    if (status) {
      if (/^[RC]/.test(status) && from === null) { from = raw; return; }
      current.changes.push([status[0], from ?? raw, raw]);
      status = from = null;
      return;
    }
    const field = raw.replace(/^\n/, '');
    if (field[0] === '\x1e') {
      const [t, id, ...parents] = field.slice(1).trim().split(' ');
      if (parents.length < 2 && ++ordinary > maxCommits) { truncated = true; return; }
      current = { t: Number(t), id, parents, changes: [] };
      log.push(current);
    } else if (field) status = field;
  };
  let rest = '';
  child.stdout.setEncoding('utf8');
  for await (const chunk of child.stdout) {
    const parts = (rest + chunk).split('\0');
    rest = parts.pop();
    for (const p of parts) { take(p); if (truncated) break; }
    if (truncated) break;
  }
  if (truncated) child.kill();
  else if (rest) take(rest);
  const code = await done;
  if (code !== 0 && !truncated) throw new Error(`git log failed: ${stderr.trim()}`);

  // git subtree, for one, moves the other repository's files into a folder in the merge itself.
  const tree = (id) => new Map(run(dir, 'ls-tree', '-r', '-z', id).split('\0').filter(Boolean).map((l) => [l.slice(l.indexOf('\t') + 1), l.slice(0, l.indexOf('\t'))]));
  const movedBy = ({ id, parents }, from) => {
    const old = tree(from), before = parents.filter((p) => p !== from).map(tree), moved = [];
    for (const [file, blob] of tree(id)) {
      if (before.some((t) => t.has(file))) continue;
      // The same file one or more folders up.
      for (let i = file.indexOf('/') + 1; i; i = file.indexOf('/', i) + 1) if (old.get(file.slice(i)) === blob) { moved.push([file.slice(i), file]); break; }
    }
    return moved;
  };
  const commits = followNames(log, alive, movedBy);
  repairDates(commits);
  commits.reverse();
  return {
    name: name ?? repoName(dir),
    shallow,
    truncated,
    files: [...alive],
    commits: commits.map((c) => ({ t: c.t, files: [...c.files] })),
  };
}
