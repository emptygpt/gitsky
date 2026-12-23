// Shared by the SVG writer and the interactive page. The page receives these
// functions as source text, so each one must stand on its own.

export const THEMES = {
  night: { page: '#17457f', disc: '#0c2a55', line: '#9cc3ee', text: '#eef5ff', soft: '#a9c6e8', far: '#ff9d8a', temps: ['#a9d4ff', '#ffffff', '#ffe7a8', '#ffb175', '#f2846b'] },
  day: { page: '#ffffff', disc: '#e6eef6', line: '#4f76a3', text: '#10294d', soft: '#4b6484', far: '#c8361d', temps: ['#0b57d0', '#17386b', '#4a4a63', '#96502f', '#c03a20'] },
};

/** 0 = touched most recently, 1 = untouched since the beginning. */
export function age(last, start, end) {
  return end > start ? Math.sqrt(Math.max(0, (end - last) / (end - start))) : 0;
}

export function mix(colors, t) {
  const p = Math.min(0.9999, Math.max(0, t)) * (colors.length - 1), i = Math.floor(p), f = p - i;
  const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const a = rgb(colors[i]), b = rgb(colors[i + 1]);
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('');
}

/** Below 1: how much to shrink faint stars as a repository gets bigger. Above 1: how much to lift them in a small one. The brightest keep their size. */
export const crowding = (loose) => Math.max(0.42, Math.min(6, Math.sqrt(700 / Math.max(1, loose))));

/** Constellation members keep a minimum size so the figures stay readable. */
export function radius(commits, max, member, crowd = 1) {
  const t = Math.log(1 + commits) / Math.log(1 + Math.max(max, 8));
  const least = 0.7 * Math.max(1, crowd), shrink = Math.min(1, crowd);
  const r = least + (11.2 - least) * Math.pow(t, 2.3);
  return member ? Math.max(2.6, r) : Math.max(0.7, r * (shrink + (1 - shrink) * Math.pow(t, 6)));
}

/** Outline of a printed-atlas star: points for bright ones, null for a plain dot. */
export function points(r) {
  const n = r > 7.6 ? 8 : r > 5.6 ? 6 : r > 4 ? 5 : 0;
  if (!n) return null;
  const out = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2, d = i % 2 ? r * 0.56 : r * 1.35;
    out.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  return out;
}
