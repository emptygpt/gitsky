import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Repositories are untrusted input. These settings stop a folder inside one from
// posing as a repository with its own config, which could run programs, and keep
// personal settings from changing what git prints.
const SAFE = ['safe.bareRepository=explicit', 'core.fsmonitor=false', 'log.showSignature=false', 'log.showRoot=true', 'log.diffMerges=off'].flatMap((c) => ['-c', c]);
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[k];

export const run = (cwd, ...args) =>
  execFileSync('git', [...SAFE, ...args], { cwd, env, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });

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

/** Clone history only (no file contents). Returns the directory and a cleanup function. */
export function cloneHistory(url) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitsky-'));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    run(tmpdir(), 'clone', '--quiet', '--filter=blob:none', '--no-checkout', '--single-branch', '--', url, dir);
  } catch (e) {
    cleanup();
    const said = String(e.stderr || e.message).trim();
    const hint = /not found|could not read Username|Authentication failed/i.test(said) ? 'It does not exist or is private. Check the spelling, or clone it yourself and run gitsky inside.' : said;
    throw new Error(`Could not read ${withoutSecrets(url)}\n${hint}`);
  }
  return { dir, cleanup };
}

export function openRepo(target) {
  if (existsSync(target)) {
    try {
      return { dir: run(target, 'rev-parse', '--show-toplevel').trim(), cleanup() {}, name: null };
    } catch (e) {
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
export const nameFromUrl = (url) => withoutSecrets(url).replace(/\/+$/, '').replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/');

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
 */
function followNames(log, alive) {
  const byId = new Map(log.map((c) => [c.id, c]));
  // Main history: everything built on the oldest commit of the first-parent line.
  let root = log[0];
  while (byId.has(root?.parents[0])) root = byId.get(root.parents[0]);
  if (root) root.main = true;
  for (let i = log.length - 1; i >= 0; i--) if (log[i].parents.some((p) => byId.get(p)?.main)) log[i].main = true;

  const main = new Map();
  const commits = [];
  for (const c of log) {
    if (!c.main) {
      c.names ??= new Map(main);
      for (const p of c.parents) { const q = byId.get(p); if (q && !q.main) q.names ??= c.names; }
    }
    if (c.parents.length > 1) {
      // What a merge brings in starts from the names in use at the merge.
      for (const p of c.parents) { const q = byId.get(p); if (q && !q.main) q.names ??= new Map(c.names ?? main); }
      continue;
    }
    const names = c.names ?? main;
    const files = new Set();
    for (const [kind, a, b] of c.changes) {
      const file = names.has(b) ? names.get(b) : b;
      // Going back in time: before a rename, the old name is this file and the
      // new name was some other file. Before a file was added, a name we were
      // following belonged to some other file too.
      if (kind === 'R') { names.set(b, null); names.set(a, file); }
      else if (kind === 'A' && names.has(a)) names.set(a, null);
      if (alive.has(file)) files.add(file);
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
  const child = spawn('git', [...SAFE, 'log', '-z', '--name-status', partial ? '-M100%' : '-M',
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

  const commits = followNames(log, alive);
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
