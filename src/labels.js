import path from 'node:path';
import { VIEW, isSmall } from './layout.js';
import { radius, crowding } from './look.js';

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\uff01-\uff60]/u;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\ufe0f/u;
// What a reader sees as one character can be many code units, so never cut inside one.
const letters = (text) => Array.from(new Intl.Segmenter('en').segment(text), (s) => s.segment);
/** Rough width of a text, where a Latin letter is 1 and a Chinese character is 2. */
export const cells = (text) => letters(text).reduce((n, c) => n + (EMOJI.test(c) ? 2.5 : WIDE.test(c) ? 2 : 1), 0);

/** Shorten a text that is wider than `most` Latin letters. */
export function clip(text, most) {
  if (cells(text) <= most) return text;
  let out = '', used = 0;
  for (const c of letters(text)) { used += cells(c); if (used > most - 1) break; out += c; }
  return out + '…';
}

const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Choose label positions that touch no other label and no bright star. */
export function placeLabels(model) {
  const { stars, groups } = model;
  const max = stars[0]?.commits ?? 1;
  const crowd = crowding(stars.filter((s) => s.group < 0).length);
  const small = isSmall(model);
  const boxes = stars.slice(0, small ? stars.length : model.named).map((s) => {
    const r = radius(s.commits, max, s.group >= 0, crowd) * 1.2 + 1;
    return { x: s.x - r, y: s.y - r, w: 2 * r, h: 2 * r, s };
  });
  const inside = (b) => [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]
    .every(([x, y]) => Math.hypot(x - VIEW.cx, y - VIEW.cy) < VIEW.r - 6);
  const crosses = (b) => groups.some((g) => g.lines.some((l) => {
    for (let i = 1; i < 12; i++) {
      const x = stars[l.a].x + ((stars[l.b].x - stars[l.a].x) * i) / 12, y = stars[l.a].y + ((stars[l.b].y - stars[l.a].y) * i) / 12;
      if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return true;
    }
    return false;
  }));
  const place = (options, must) => {
    const free = options.filter((b) => inside(b) && !boxes.some((o) => hit(b, o)));
    const best = free.find((b) => !crosses(b)) ?? (must ? free[0] : null) ?? null;
    if (best) boxes.push(best);
    return best;
  };

  const names = [];
  for (const g of groups) {
    const text = clip(g.name, 24);
    const size = Math.max(18, Math.min(24, 13 + g.r / 14));
    const w = cells(text) * size * 0.56 + 6, h = size * 1.15;
    const options = [];
    const near = (b) => Math.min(...g.members.map((m) => Math.hypot(
      Math.max(b.x - stars[m].x, 0, stars[m].x - b.x - w), Math.max(b.y - stars[m].y, 0, stars[m].y - b.y - h))));
    const mean = (k) => g.members.reduce((s, m) => s + stars[m][k], 0) / g.members.length;
    const mx = mean('x'), my = mean('y');
    for (let dy = -1.2; dy <= 1.2; dy += 0.1) for (let dx = -0.9; dx <= 0.9; dx += 0.15) {
      const b = { x: g.x + dx * g.r - w / 2, y: g.y + dy * g.r - h / 2, w, h };
      // Close to the figure and to its middle, and below it when there is a choice.
      b.cost = near(b) * 1.5 + Math.hypot(b.x + w / 2 - mx, b.y + h / 2 - my) * 0.6 + (b.y < my ? 8 : 0);
      options.push(b);
    }
    options.sort((a, b) => a.cost - b.cost);
    const b = place(options, true);
    if (!b) continue;
    const x = b.x + b.w / 2, y = b.y + h * 0.8, far = (m) => Math.hypot(stars[m].x - x, stars[m].y - y);
    names.push({ group: groups.indexOf(g), text, size, x, y, star: g.members.reduce((p, q) => (far(q) < far(p) ? q : p)) });
  }
  const files = [];
  const wanted = small ? stars.map((_, i) => i) : [...new Set([...groups.flatMap((g) => g.members.slice(0, 2)), ...stars.slice(0, 12).map((_, i) => i)])].sort((a, b) => a - b);
  for (const i of wanted) {
    const s = stars[i];
    if (!s || (s.commits < 2 && !small)) continue;
    const text = clip(path.posix.basename(s.file), 24);
    const r = radius(s.commits, max, s.group >= 0, crowd) * 1.2 + 4;
    for (const size of small ? [20, 16] : [15.5, 13]) {
      const w = (cells(text) * 0.5 + text.replace(/[^A-Z]/g, '').length * 0.2) * size + 2, h = size * 1.1;
      const side = (at, x, y) => ({ x: s.x + x - (at === 'end' ? w : at === 'middle' ? w / 2 : 0), y: s.y + y, w, h, at, from: s.x + x });
      const b = place([
        side('start', r, -h / 2), side('end', -r, -h / 2), side('middle', 0, r), side('middle', 0, -r - h),
        side('start', r * 0.7, r * 0.5), side('start', r * 0.7, -r * 0.5 - h), side('end', -r * 0.7, r * 0.5), side('end', -r * 0.7, -r * 0.5 - h),
      ]);
      if (b) { files.push({ text, size, x: b.from, y: b.y + h * 0.8, at: b.at, star: i }); break; }
    }
  }
  return { names, files };
}
