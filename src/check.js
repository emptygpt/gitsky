import { run, readHistory } from './git.js';
import { MANIFEST, BULK_COMMIT } from './model.js';

// Chosen with scripts/backtest.js. Looser settings catch more and nag much more.
export const DEFAULTS = { window: 5000, alike: 10, sure: 0.6, atMost: 2 };

/**
 * Files that the past commits most like this change also touched, surest first.
 * `commits` is oldest first. A past commit is alike when it shares at least
 * half its files with the change, allowing it the one file that may be missing.
 */
export function forgotten(changed, commits, { alike, sure, atMost } = DEFAULTS) {
  const plain = (files) => files.filter((f) => !MANIFEST.test(f));
  const shared = commits.map((c) => plain(c.files))
    .map((files, age) => ({ files, age, both: files.length > BULK_COMMIT ? 0 : files.filter((f) => changed.has(f)).length }))
    .filter((c) => c.both);
  // New files say nothing about habits, so only files with a past are compared.
  const known = new Set(shared.flatMap((c) => c.files.filter((f) => changed.has(f)))).size;
  const near = shared.map((c) => ({ ...c, score: c.both / Math.max(known, c.files.length - 1) }))
    .filter((c) => c.score >= 0.5)
    .sort((p, q) => q.score - p.score || q.age - p.age).slice(0, alike);
  const counts = new Map();
  for (const c of near) for (const f of c.files) if (!changed.has(f)) counts.set(f, (counts.get(f) ?? 0) + 1);
  const of = near.length;
  // The + 2 asks for more agreement when there are few such commits: 3 of 3, 5 of 6, 8 of 10.
  return [...counts].filter(([, n]) => n >= 3 && n / (of + 2) >= sure)
    .map(([file, together]) => ({ file, together, of, share: together / of }))
    .sort((p, q) => q.together - p.together).slice(0, atMost);
}

/** Compare the working tree, or everything since a base branch, with the project's habits. */
export async function check(dir, { base = null } = {}) {
  let from = 'HEAD', chosen = base;
  if (!base) {
    // Work already committed on this branch counts as part of the change.
    try { if (run(dir, 'rev-list', '--count', 'origin/HEAD..HEAD').trim() !== '0') chosen = 'origin/HEAD'; } catch { /* no remote */ }
  }
  if (chosen) {
    try {
      const tip = run(dir, 'rev-parse', '--verify', '--quiet', '--end-of-options', `${chosen}^{commit}`).trim();
      from = run(dir, 'merge-base', tip, 'HEAD').trim();
    } catch {
      throw new Error(`Cannot compare with "${chosen}". Fetch that branch first, with its history.`);
    }
  }
  const list = (...a) => run(dir, ...a).split('\0').filter(Boolean);
  const history = await readHistory(dir, { maxCommits: DEFAULTS.window, rev: from });
  const changed = new Set([
    ...list('diff', '--name-only', '--no-renames', '-z', from, '--'),
    ...list('ls-files', '--others', '--exclude-standard', '-z'),
  ]);
  const missing = changed.size > BULK_COMMIT ? [] : forgotten(changed, history.commits);
  return { changed: [...changed], missing, base: chosen, enough: history.commits.length >= 20, commits: history.commits.length, shallow: history.shallow, tooBig: changed.size > BULK_COMMIT };
}
