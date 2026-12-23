import path from 'node:path';

// Files that change with every release, whatever the release is about.
export const MANIFEST = /(^|\/)(package\.json|lerna\.json|(change|history|release|news)[\w-]*(\.\w+)?|[^/]*\.lock)$/i;

const MAX_NAMED = 260;       // stars that can join a constellation
const MAX_CONSTELLATIONS = 22;
const MAX_MEMBERS = 16;
export const BULK_COMMIT = 30;      // larger commits are sweeps, not evidence that files belong together

const key = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);

/** Louvain community detection on a weighted graph. Deterministic: nodes are visited in order. */
export function louvain(n, edges, resolution = 1) {
  let node2comm = Array.from({ length: n }, (_, i) => i);
  let size = n;
  let graph = edges;
  for (let level = 0; level < 12; level++) {
    const adj = Array.from({ length: size }, () => new Map());
    const degree = new Float64Array(size);
    let total = 0;
    for (const [a, b, w] of graph) {
      total += w;
      degree[a] += w; degree[b] += w;
      if (a !== b) {
        adj[a].set(b, (adj[a].get(b) ?? 0) + w);
        adj[b].set(a, (adj[b].get(a) ?? 0) + w);
      }
    }
    if (!total) break;
    const comm = Array.from({ length: size }, (_, i) => i);
    const sum = Float64Array.from(degree);
    let moved = false;
    for (let pass = 0; pass < 30; pass++) {
      let changed = 0;
      for (let i = 0; i < size; i++) {
        const own = comm[i];
        sum[own] -= degree[i];
        const links = new Map([[own, 0]]);
        for (const [j, w] of adj[i]) links.set(comm[j], (links.get(comm[j]) ?? 0) + w);
        let best = own;
        let bestGain = links.get(own) - (resolution * degree[i] * sum[own]) / (2 * total);
        for (const [c, w] of links) {
          const gain = w - (resolution * degree[i] * sum[c]) / (2 * total);
          if (gain > bestGain + 1e-9) { best = c; bestGain = gain; }
        }
        sum[best] += degree[i];
        if (best !== own) { comm[i] = best; changed++; moved = true; }
      }
      if (!changed) break;
    }
    if (!moved) break;
    const ids = new Map();
    const renum = comm.map((c) => { if (!ids.has(c)) ids.set(c, ids.size); return ids.get(c); });
    node2comm = node2comm.map((c) => renum[c]);
    const merged = new Map();
    for (const [a, b, w] of graph) {
      const k = key(renum[a], renum[b]);
      merged.set(k, (merged.get(k) ?? 0) + w);
    }
    graph = [...merged].map(([k, w]) => [Math.floor(k / 1e6), k % 1e6, w]);
    size = ids.size;
  }
  return node2comm;
}

/** Strongest set of links that joins every member without a loop, so shapes read as constellations. */
export function spanningTree(members, edges) {
  const parent = new Map(members.map((m) => [m, m]));
  const find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
  const out = [];
  for (const e of [...edges].sort((p, q) => q.strength - p.strength || p.a - q.a || p.b - q.b)) {
    const a = find(e.a), b = find(e.b);
    if (a !== b) { parent.set(a, b); out.push(e); }
  }
  return out;
}

function commonDir(files) {
  let dir = '';
  for (;;) {
    const counts = new Map();
    for (const f of files) {
      if (dir && !f.startsWith(dir + '/')) continue;
      const rest = dir ? f.slice(dir.length + 1) : f;
      const i = rest.indexOf('/');
      if (i > 0) counts.set(rest.slice(0, i), (counts.get(rest.slice(0, i)) ?? 0) + 1);
    }
    const [top] = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    if (!top || top[1] < files.length * 0.6) return dir;
    dir = dir ? `${dir}/${top[0]}` : top[0];
  }
}

/** A folder names a constellation only when no other constellation lives there; otherwise its brightest file does. */
function nameConstellations(groups, stars) {
  const dirs = groups.map((g) => commonDir(g.members.map((m) => stars[m].file)));
  const used = new Set();
  groups.forEach((g, i) => {
    const file = stars[g.members[0]].file;
    const base = path.posix.basename(file), lead = base.replace(/(?!^)\..*$/, '').replace(/[-_](test|spec)$/, '');
    const parent = path.posix.basename(path.posix.dirname(file));
    const alone = dirs[i] && dirs.filter((d) => d === dirs[i]).length === 1;
    const options = [alone && dirs[i].split('/').slice(-2).join('/'), !/^(index|main|mod|__init__|package)$/.test(lead) && lead, parent !== '.' && `${parent}/${base}`, parent !== '.' && `${parent}/${lead}`, base, file];
    g.name = options.find((n) => n && !used.has(n)) ?? file;
    used.add(g.name);
  });
}

const stem = (f) => path.posix.basename(f).replace(/\..*$/, '').toLowerCase();

// Files nobody would be surprised to see change alongside others.
const EXPECTED = /(^|\/)(t|tests?|specs?|__tests__|testing|docs?|documentation|examples?|samples?|\.github|文档|文檔|测试|測試|示例|[^/]*[-_]tests?)\/|(^|\/)(package\.json|deno\.jsonc?|pyproject\.toml|Cargo\.toml|go\.mod|setup\.(py|cfg)|__init__\.py|version[^/]*|(change|release|history|readme|news|security|license)[^/]*)$|[._-](test|spec)[-.]/i;

export function buildModel(history) {
  const count = new Map(history.files.map((f) => [f, 0]));
  const first = new Map();
  const last = new Map();
  for (const c of history.commits) {
    for (const f of c.files) {
      count.set(f, count.get(f) + 1);
      if (!first.has(f)) first.set(f, c.t);
      last.set(f, Math.max(c.t, last.get(f) ?? 0));
    }
  }
  const times = history.commits.map((c) => c.t);
  const start = times.reduce((a, b) => Math.min(a, b), Infinity);
  const end = times.reduce((a, b) => Math.max(a, b), 0);

  const stars = history.files
    .map((file) => ({ file, commits: count.get(file), first: first.get(file) ?? start, last: last.get(file) ?? start, group: -1 }))
    .sort((a, b) => b.commits - a.commits || (a.file < b.file ? -1 : 1));
  const index = new Map(stars.map((s, i) => [s.file, i]));
  const named = Math.min(MAX_NAMED, stars.filter((s) => s.commits >= 2).length);

  const co = new Map();
  for (const c of history.commits) {
    if (c.files.length < 2 || c.files.length > BULK_COMMIT) continue;
    // Release commits touch every manifest at once, which would drown out the real figures.
    const ids = c.files.filter((f) => !MANIFEST.test(f)).map((f) => index.get(f)).filter((i) => i < named);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) co.set(key(ids[i], ids[j]), (co.get(key(ids[i], ids[j])) ?? 0) + 1);
  }
  const minTogether = history.commits.length < 150 ? 2 : 3;
  const links = [];
  for (const [k, together] of co) {
    if (together < minTogether) continue;
    const a = Math.floor(k / 1e6), b = k % 1e6;
    links.push({ a, b, together, strength: together / (stars[a].commits + stars[b].commits - together) });
  }

  // Raise the resolution until no community is too big to read as one figure.
  let groups = [];
  for (let r = 1; r < 40; r *= 1.35) {
    const comm = louvain(named, links.map((l) => [l.a, l.b, l.strength]), r);
    const byComm = new Map();
    comm.forEach((c, i) => { if (!byComm.has(c)) byComm.set(c, []); byComm.get(c).push(i); });
    groups = [...byComm.values()].filter((m) => m.length >= 3);
    if (groups.every((m) => m.length <= MAX_MEMBERS)) break;
  }
  const weight = (m) => m.reduce((s, i) => s + stars[i].commits, 0);
  groups = groups
    .map((m) => m.slice(0, MAX_MEMBERS))
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, MAX_CONSTELLATIONS)
    .map((members) => {
      const set = new Set(members);
      const lines = spanningTree(members, links.filter((l) => set.has(l.a) && set.has(l.b)));
      const linked = new Set(lines.flatMap((l) => [l.a, l.b]));
      return { members: members.filter((m) => linked.has(m)), lines };
    })
    .filter((g) => g.members.length >= 3);
  groups.forEach((g, i) => g.members.forEach((m) => { stars[m].group = i; }));
  nameConstellations(groups, stars);

  // Files in different top-level folders that still move together. Tests, docs
  // and manifests are expected to follow the code, so they are left out.
  const top = (f) => (f.includes('/') ? f.slice(0, f.indexOf('/')) : '');
  const distant = links
    .map((l) => ({ ...l, share: l.together / Math.min(stars[l.a].commits, stars[l.b].commits) }))
    .filter((l) => {
      const a = stars[l.a].file, b = stars[l.b].file;
      return l.together >= 4 && l.share >= 0.35 && top(a) !== top(b) && stem(a) !== stem(b) && !EXPECTED.test(a) && !EXPECTED.test(b);
    })
    .sort((p, q) => q.strength - p.strength || q.together - p.together)
    .slice(0, 20);

  return { name: history.name, truncated: history.truncated, start, end, commits: history.commits, stars, named, groups, links, distant, index };
}
