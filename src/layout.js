export const VIEW = { w: 1400, h: 1200, cx: 700, cy: 600, r: 520 };

/** Small enough to label every file and keep the stars near the middle. */
export const isSmall = (model) => model.stars.length <= 40;

export function rng(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shape(group, rand) {
  const n = group.members.length;
  const at = new Map(group.members.map((m, i) => [m, i]));
  const p = group.members.map((_, i) => ({ x: Math.cos(i * 2.4) * Math.sqrt(i + 1) + rand() * 0.6, y: Math.sin(i * 2.4) * Math.sqrt(i + 1) + rand() * 0.6 }));
  const springs = group.lines.map((l) => [at.get(l.a), at.get(l.b), 0.9 + rand() * 0.9]);
  for (let step = 0; step < 500; step++) {
    const heat = 0.12 * (1 - step / 500) + 0.005;
    const f = p.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = p[i].x - p[j].x, dy = p[i].y - p[j].y;
      const d2 = dx * dx + dy * dy + 0.01;
      const k = 1.1 / d2;
      f[i].x += dx * k; f[i].y += dy * k; f[j].x -= dx * k; f[j].y -= dy * k;
    }
    for (const [a, b, len] of springs) {
      const dx = p[b].x - p[a].x, dy = p[b].y - p[a].y, d = Math.hypot(dx, dy) || 0.01;
      const k = (2.2 * (d - len)) / d;
      f[a].x += dx * k; f[a].y += dy * k; f[b].x -= dx * k; f[b].y -= dy * k;
    }
    p.forEach((q, i) => {
      const m = Math.hypot(f[i].x, f[i].y) || 1, s = Math.min(m, 3) / m;
      q.x += f[i].x * s * heat - q.x * 0.004; q.y += f[i].y * s * heat - q.y * 0.004;
    });
  }
  const minX = Math.min(...p.map((q) => q.x)), maxX = Math.max(...p.map((q) => q.x));
  const minY = Math.min(...p.map((q) => q.y)), maxY = Math.max(...p.map((q) => q.y));
  const mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
  const reach = Math.max(...p.map((q) => Math.hypot(q.x - mx, q.y - my))) || 1;
  return p.map((q) => ({ x: (q.x - mx) / reach, y: (q.y - my) / reach }));
}

/** Place every star. Adds x and y to stars, and x, y and r to constellations. */
export function layout(model) {
  const { cx, cy, r: R } = VIEW;
  const rand = rng(model.name);
  const { groups, stars } = model;

  const discs = groups.map((g, i) => {
    const a = i * 2.39996 + rand() * 0.4, d = groups.length === 1 ? 0 : Math.sqrt((i + 0.5) / groups.length) * 0.8;
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.55 + Math.sqrt(g.members.length) * 0.42 };
  });
  const area = discs.reduce((s, d) => s + d.r * d.r, 0);
  const scale = Math.min(0.3, Math.sqrt(0.6 / (area || 1)));
  discs.forEach((d) => { d.r *= scale; });
  for (let step = 0; step < 1200; step++) {
    for (let i = 0; i < discs.length; i++) for (let j = i + 1; j < discs.length; j++) {
      const a = discs[i], b = discs[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.001;
      const push = (a.r + b.r) * 1.04 - d;
      if (push > 0) {
        const k = (push / d) * 0.3;
        a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k;
      }
    }
    for (const d of discs) {
      const m = Math.hypot(d.x, d.y), limit = 0.965 - d.r;
      if (m > limit) { d.x *= limit / m; d.y *= limit / m; }
    }
  }
  groups.forEach((g, i) => {
    const d = discs[i];
    g.x = cx + d.x * R; g.y = cy + d.y * R; g.r = d.r * R;
    const inner = g.r * 0.8;
    shape(g, rand).forEach((p, k) => {
      const s = stars[g.members[k]];
      s.x = g.x + p.x * inner; s.y = g.y + p.y * inner - g.r * 0.07;
    });
  });

  // Everything else fills the sky, thicker along a band like the Milky Way.
  const tilt = rand() * Math.PI;
  const nx = -Math.sin(tilt), ny = Math.cos(tilt);
  const taken = stars.filter((s) => s.group >= 0);
  const small = isSmall(model), loose = stars.length - taken.length;
  const reach = small ? Math.min(0.9, (loose - 1) / 25 + 0.35 * Math.min(1, stars.length - 1) + groups.length * 0.1) : 0.975;
  const gap = small ? 260 / Math.sqrt(loose || 1) : 18;
  for (const s of stars) {
    if (s.group >= 0) continue;
    const mine = rng(model.name + s.file);
    const bright = small || s.commits >= 5;
    for (let tries = 0; tries < 40; tries++) {
      const a = mine() * Math.PI * 2, d = Math.sqrt(mine()) * reach;
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      const off = x * nx + y * ny + 0.12 * Math.sin((x * ny - y * nx) * 4);
      s.x = cx + x * R; s.y = cy + y * R;
      if (!small && mine() > 0.22 + 0.78 * Math.exp(-(off * off) / 0.045)) continue;
      if (!bright || taken.every((t) => Math.hypot(t.x - s.x, t.y - s.y) > gap)) break;
    }
    if (bright) taken.push(s);
  }
  return model;
}
