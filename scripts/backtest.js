// How good is "gitsky check"? Replays the last 1000 commits of real projects,
// oldest first. Each commit is judged knowing only the commits, file names and
// renames that came before it.
//   node scripts/backtest.js redis/redis vuejs/core
import { openRepo, run, isNoise } from '../src/git.js';
import { forgotten, DEFAULTS } from '../src/check.js';
import { MANIFEST, BULK_COMMIT } from '../src/model.js';

const LAST = 1000, SOON = 10;

/** Commits oldest first, with what each did to file names. Merges are left out, as in readHistory. */
export function readForward(dir, max) {
  const log = run(dir, '-c', 'core.quotePath=false', 'log', '--no-merges', '--name-status', '-M100%', `--max-count=${max}`, '--format=%x1e', 'HEAD');
  return log.split('\x1e').slice(1).reverse().map((c) => c.split('\n').filter(Boolean).map((l) => l.split('\t')));
}

/** The files each commit touched. A file is an object, so a rename changes its name and not its past. */
export function follow(raw) {
  const now = new Map();
  const at = (path) => now.get(path) ?? now.set(path, { path }).get(path);
  return raw.map((lines) => {
    const files = new Set(), gone = [], moved = [];
    for (const [status, a, b] of lines) {
      const file = at(a);
      if (status[0] === 'R') { now.delete(a); moved.push([b, file]); }
      if (status === 'D') { now.delete(a); gone.push(file); }
      if (!isNoise(b ?? a) && !MANIFEST.test(b ?? a)) files.add(file);
    }
    for (const [b, file] of moved) { file.path = b; now.set(b, file); }
    return { files: [...files], gone };
  });
}

/** The obvious rule to beat: always name the file seen most often with any of the changed ones. */
export function usualPartner(changed, commits) {
  const counts = new Map();
  for (const { files } of commits) {
    if (files.length > BULK_COMMIT || !files.some((f) => changed.has(f))) continue;
    for (const f of files) if (!changed.has(f)) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  return top ? [{ file: top[0] }] : [];
}

/** Every commit counts once, however many files it has: a 30-file commit is not 30 times the evidence. */
export function replay(commits, rule, { last = LAST, window = DEFAULTS.window } = {}) {
  const cut = Math.max(0, commits.length - last), past = [], uses = new Map();
  const sum = { commits: 0, warned: 0, names: 0, soon: 0, chance: 0, pairs: 0, spoke: 0, caught: 0, right: 0 };
  commits.forEach(({ files, gone }, i) => {
    if (i >= cut && files.length && files.length <= BULK_COMMIT) {
      const known = past.slice(-window);
      const next = new Set(commits.slice(i + 1, i + 1 + SOON).flatMap((c) => c.files));
      sum.commits++;
      const said = rule(new Set(files), known);
      if (said.length) sum.warned++;
      for (const { file } of said) {
        sum.names++;
        if (next.has(file)) sum.soon++;
        const recent = known.slice(-1000);
        sum.chance += 1 - (1 - recent.filter((c) => c.files.includes(file)).length / recent.length) ** SOON;
      }
      if (files.length > 1) {
        sum.pairs++;
        for (const lost of files) {
          const said = rule(new Set(files.filter((f) => f !== lost)), known);
          if (!said.length) continue;
          const hit = said.some((s) => s.file === lost);
          sum.spoke += 1 / files.length;
          if (hit) { sum.caught += 1 / files.length; sum.right += 1 / files.length / said.length; }
        }
      }
    }
    // Like the real command, know nothing of files that no longer exist.
    for (const f of gone) for (const c of uses.get(f) ?? []) c.files = c.files.filter((x) => x !== f);
    const entry = { files: files.filter((f) => !gone.includes(f)) };
    past.push(entry);
    for (const f of entry.files) uses.has(f) ? uses.get(f).push(entry) : uses.set(f, [entry]);
  });
  return {
    commits: sum.commits,
    warned: sum.warned / sum.commits,        // spoke about a commit as it really was
    soon: sum.soon / sum.names,              // ...and the file it named was changed within the next 10 commits
    chance: sum.chance / sum.names,          // ...which that file would have been anyway, at its usual pace
    caught: sum.caught / sum.pairs,          // one file taken out: named it
    right: sum.caught / sum.spoke,           // one file taken out, and it spoke: that file was among the names
    exact: sum.right / sum.spoke,            // the same, counting a second wrong name against it
    // Most changes forget nothing, so most warnings a person sees come from complete ones.
    // If one change in ten forgot a file, this is the share of warnings that would be right.
    trust: (0.1 * sum.caught / sum.pairs) / (0.1 * sum.spoke / sum.pairs + 0.9 * sum.warned / sum.commits),
  };
}

if (process.argv[1]?.endsWith('backtest.js')) {
  const pct = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : 'n/a').padStart(6);
  console.log('warned  = spoke about real commits, left as they were (next 10 / chance: the file it named was changed in the next 10 commits / would have been anyway)');
  console.log('caught  = one file taken out of a commit, and it named that file; right = when it spoke then, how often that file was named');
  console.log('trust   = the share of all warnings that would be right if one change in ten forgot a file\n');
  for (const name of process.argv.slice(2)) {
    const repo = openRepo(name);
    try {
      const raw = readForward(repo.dir, LAST + DEFAULTS.window);
      for (const [label, rule] of [['check', forgotten], ['usual partner', usualPartner]]) {
        const r = replay(follow(raw), rule);
        console.log(`${name} ${label.padEnd(13)} warned ${pct(r.warned)} (next 10 ${pct(r.soon)} / chance ${pct(r.chance)})  caught ${pct(r.caught)}  right ${pct(r.right)}  trust ${pct(r.trust)}`);
      }
    } finally { repo.cleanup(); }
  }
}
