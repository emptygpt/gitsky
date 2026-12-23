import { VIEW, rng } from './layout.js';
import { cells, clip } from './labels.js';
import { THEMES, age, mix, radius, points, crowding } from './look.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '');
const n = (v) => String(Math.round(v * 10) / 10);
const num = (v) => v.toLocaleString('en-US');
const SERIF = `'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua','URW Palladio L',P052,Georgia,serif`;
export const count = (v, word) => `${num(v)} ${word}${v === 1 ? '' : 's'}`;
const month = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Commits per slice of the project's life, clockwise from the top. */
export function rim(model, slices = 240) {
  const bins = new Array(slices).fill(0);
  const span = model.end - model.start || 1;
  for (const c of model.commits) bins[Math.min(slices - 1, Math.floor(((c.t - model.start) / span) * slices))]++;
  const peak = Math.max(...bins, 1);
  return bins.map((b) => Math.sqrt(b / peak));
}

/** Angles of each New Year inside the project's life, thinned so labels do not collide. */
export function years(model) {
  const span = model.end - model.start || 1;
  const from = new Date(model.start * 1000).getUTCFullYear() + 1, to = new Date(model.end * 1000).getUTCFullYear();
  const step = Math.max(1, Math.ceil((to - from + 1) / 24));
  const out = [];
  for (let y = from; y <= to; y += step) {
    const f = (Date.UTC(y, 0, 1) / 1000 - model.start) / span;
    if (f > 0.02 && f < 0.98) out.push({ year: y, f });
  }
  return out;
}

/** Strong far-apart pairs that no constellation joins, as gentle curves. */
export function farArcs(model, most = 6) {
  const joined = new Set(model.groups.flatMap((g) => g.lines.map((l) => `${l.a},${l.b}`)));
  return model.distant.filter((l) => !joined.has(`${l.a},${l.b}`)).slice(0, most).map((l) => {
    const p = model.stars[l.a], q = model.stars[l.b];
    return { ...l, bend: [(p.x + q.x) / 2 + (q.y - p.y) * 0.14, (p.y + q.y) / 2 - (q.x - p.x) * 0.14] };
  });
}

export function renderSvg(model, labels, { theme = 'night', animate = true } = {}) {
  const c = THEMES[theme];
  const { w, h, cx, cy, r: R } = VIEW;
  const { stars, groups } = model;
  const max = stars[0]?.commits ?? 1;
  const crowd = crowding(stars.filter((s) => s.group < 0).length);
  const color = (s) => mix(c.temps, age(s.last, model.start, model.end));
  const o = [];
  const text = (x, y, size, str, extra = '') => o.push(`<text x="${n(x)}" y="${n(y)}" font-size="${size}" ${extra}>${esc(str)}</text>`);

  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`Star map of ${model.name}: ${count(stars.length, 'file')}, ${count(model.commits.length, 'commit')}, ${count(groups.length, 'constellation')}`)}" font-family="${SERIF}" fill="${c.text}">`);
  if (animate) o.push('<style>@keyframes t{50%{opacity:.72}}.t{animation:t 5s ease-in-out infinite}@media(prefers-reduced-motion:reduce){.t{animation:none}}</style>');
  o.push(`<rect width="${w}" height="${h}" fill="${c.page}"/><circle cx="${cx}" cy="${cy}" r="${R}" fill="${c.disc}"/>`);

  o.push(`<g fill="none" stroke="${c.line}" stroke-width=".7" opacity=".28">`);
  for (const f of [0.25, 0.5, 0.75]) o.push(`<circle cx="${cx}" cy="${cy}" r="${n(R * f)}"/>`);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    o.push(`<path d="M${n(cx + Math.sin(a) * R * 0.04)} ${n(cy - Math.cos(a) * R * 0.04)}L${n(cx + Math.sin(a) * R)} ${n(cy - Math.cos(a) * R)}"/>`);
  }
  o.push('</g>');

  const bins = rim(model);
  let d = '';
  bins.forEach((b, i) => {
    if (!b) return;
    const a = ((i + 0.5) / bins.length) * Math.PI * 2, r0 = R + 5, r1 = r0 + 3 + b * 26;
    d += `M${n(cx + Math.sin(a) * r0)} ${n(cy - Math.cos(a) * r0)}L${n(cx + Math.sin(a) * r1)} ${n(cy - Math.cos(a) * r1)}`;
  });
  o.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${c.line}" stroke-width="1.6"/><path d="${d}" stroke="${c.text}" stroke-width="3.4" opacity=".85"/>`);
  for (const y of years(model)) {
    const deg = y.f * 360, low = deg > 90 && deg < 270;
    text(0, 0, 17, y.year, `fill="${c.soft}" text-anchor="middle" transform="translate(${n(cx + Math.sin(y.f * 2 * Math.PI) * (R + (low ? 53 : 43)))} ${n(cy - Math.cos(y.f * 2 * Math.PI) * (R + (low ? 53 : 43)))}) rotate(${n(low ? deg + 180 : deg)})"`);
  }

  const far = new Set(model.distant.map((l) => `${l.a},${l.b}`));
  for (const pass of [false, true]) {
    let p = '';
    for (const g of groups) for (const l of g.lines) {
      if (far.has(`${l.a},${l.b}`) !== pass) continue;
      const a = stars[l.a], b = stars[l.b], dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ra = radius(a.commits, max, true, crowd) * 1.3 + 3, rb = radius(b.commits, max, true, crowd) * 1.3 + 3;
      if (dist <= ra + rb) continue;
      const ux = (b.x - a.x) / dist, uy = (b.y - a.y) / dist;
      p += `M${n(a.x + ux * ra)} ${n(a.y + uy * ra)}L${n(b.x - ux * rb)} ${n(b.y - uy * rb)}`;
    }
    if (p) o.push(`<path d="${p}" stroke="${pass ? c.far : c.line}" stroke-width="${pass ? 1.8 : 1.2}" opacity="${pass ? 1 : 0.8}"/>`);
  }

  const arcs = farArcs(model);
  if (arcs.length) o.push(`<path d="${arcs.map((l) => `M${n(stars[l.a].x)} ${n(stars[l.a].y)}Q${n(l.bend[0])} ${n(l.bend[1])} ${n(stars[l.b].x)} ${n(stars[l.b].y)}`).join('')}" fill="none" stroke="${c.far}" stroke-width="1.3" opacity=".7"/>`);

  // Very large repositories: keep the file small enough to embed by drawing the faintest stars as a sample.
  const faint = stars.filter((s) => s.group < 0);
  const drawn = [...faint.slice(0, 3500), ...stars.filter((s) => s.group >= 0)];
  const twinkle = rng('twinkle');
  for (const s of drawn) {
    const r = radius(s.commits, max, s.group >= 0, crowd), pts = points(r);
    const t = animate && pts ? ` class="t" style="animation-delay:-${n(twinkle() * 5)}s"` : '';
    if (pts) o.push(`<path d="M${pts.map(([x, y]) => `${n(s.x + x)} ${n(s.y + y)}`).join('L')}Z" fill="${color(s)}"${t}/>`);
    else o.push(`<circle cx="${n(s.x)}" cy="${n(s.y)}" r="${n(r)}" fill="${color(s)}"${s.group < 0 ? ' opacity=".75"' : ''}/>`);
  }

  o.push(`<g stroke="${c.disc}" stroke-width="4" stroke-linejoin="round" paint-order="stroke">`);
  for (const l of labels.files) text(l.x, l.y, l.size, l.text, `text-anchor="${l.at}" fill="${c.soft}"`);
  for (const l of labels.names) text(l.x, l.y, n(l.size), l.text, 'text-anchor="middle" font-style="italic"');
  o.push('</g>');

  // The four corners outside the circle hold the title, the counts and the key.
  const [owner, repo] = model.name.includes('/') ? model.name.split('/') : ['', model.name];
  if (owner) text(44, 62, 22, clip(owner, 40), `fill="${c.soft}"`);
  text(44, owner ? 104 : 78, cells(repo) > 13 ? 28 : 42, clip(repo, 22));
  const right = `text-anchor="end"`;
  text(w - 44, 62, 22, count(stars.length, 'file'), right);
  text(w - 44, 92, 22, count(model.commits.length, 'commit'), right);
  const from = month(model.start), to = month(model.end);
  text(w - 44, 122, 18, from === to ? from : `${from} to ${to}`, `${right} fill="${c.soft}"`);

  const by = h - 112;
  [2, 4.6, 6.4, 9].forEach((r, i) => {
    const pts = points(r), x = 52 + i * 30;
    o.push(pts ? `<path d="M${pts.map(([a, b]) => `${n(x + a)} ${n(by + b)}`).join('L')}Z"/>` : `<circle cx="${x}" cy="${by}" r="${r}"/>`);
  });
  text(44, by + 32, 17, 'Larger: changed more often', `fill="${c.soft}"`);
  c.temps.forEach((t, i) => o.push(`<circle cx="${52 + i * 22}" cy="${by + 54}" r="6" fill="${t}"/>`));
  text(44, by + 82, 17, 'Changed lately, to long untouched', `fill="${c.soft}"`);
  const key = [['Commits over time, clockwise', 'm2 6v-8m14 8v-14m14 14v-6m14 6v-11m14 11v-14', c.text, 3.4]];
  if (groups.length) key.push(['Change together', 'h60', c.line, 1.6]);
  if (arcs.length || groups.some((g) => g.lines.some((l) => far.has(`${l.a},${l.b}`)))) key.push(['And live far apart', 'h60', c.far, 2.2]);
  key.forEach(([label, line, stroke, width], i) => {
    const y = by + 46 - (key.length - 1 - i) * 30;
    o.push(`<path d="M${w - 104} ${y}${line}" stroke="${stroke}" stroke-width="${width}"/>`);
    text(w - 116, y + 5, 17, label, `${right} fill="${c.soft}"`);
  });
  text(w - 44, by + 82, 17, 'github.com/emptygpt/gitsky', `${right} fill="${c.soft}"`);
  o.push('</svg>');
  return o.join('\n');
}
