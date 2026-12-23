// Browser code for the interactive page. `viewer` is sent as source text and
// called with the data, so it may only use its arguments and the look helpers.
/* global document, window, requestAnimationFrame, devicePixelRatio, matchMedia, age, mix, radius, points */
export function viewer(D, THEMES) {
  const $ = (id) => document.getElementById(id);
  const canvas = $('sky'), screen = canvas.getContext('2d');
  let ctx = screen;
  const V = D.view, S = D.stars, N = S.length;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const embed = document.documentElement.classList.contains('embed');
  let theme = 'night', ramp = [];
  const pickTheme = () => {
    const forced = document.documentElement.dataset.theme;
    theme = forced === 'light' ? 'day' : forced === 'dark' ? 'night' : D.theme || (embed || dark.matches ? 'night' : 'day');
    const c = THEMES[theme]; ramp = Array.from({ length: 256 }, (_, i) => mix(c.temps, i / 255));
    for (const k of ['page', 'disc', 'line', 'text', 'soft', 'far']) document.documentElement.style.setProperty('--' + k, c[k]);
    document.documentElement.style.colorScheme = theme === 'night' ? 'dark' : 'light';
    dirty = true;
  };

  // Replay state: how often each star was touched up to commit `at`.
  const counts = new Uint32Array(N), lastTouch = new Float64Array(N), flare = new Float32Array(N);
  const full = S.map((s) => s[3]);
  const max = full.reduce((a, b) => Math.max(a, b), 1);
  const t0 = D.start, t1 = D.end;
  // Files that came in with a merge have no commits of their own. They show once the replay is over.
  const shown = (i) => counts[i] > 0 || (clock >= t1 && !full[i]);
  let at = 0, clock = t1, playing = false, dirty = true;
  function advance(time, glow) {
    while (at < D.commits.length && D.commits[at][0] <= time) {
      const c = D.commits[at++];
      for (let i = 1; i < c.length; i++) { counts[c[i]]++; lastTouch[c[i]] = c[0]; if (glow) flare[c[i]] = 1; }
    }
    clock = time; dirty = true;
  }
  function seek(time, glow = false) {
    if (time < clock) { counts.fill(0); lastTouch.fill(0); flare.fill(0); at = 0; }
    advance(time, glow);
  }

  // View
  let W = 0, H = 0, k = 1, ox = 0, oy = 0, hover = -1, pinned = -1;
  const pad = 46;
  function fit() {
    const span = 2 * (V.r + pad);
    k = Math.min(W, H) / span; ox = W / 2 - V.cx * k; oy = H / 2 - V.cy * k; dirty = true;
  }
  function resize() {
    const b = canvas.getBoundingClientRect(), r = Math.min(2, devicePixelRatio || 1);
    W = b.width; H = b.height; canvas.width = W * r; canvas.height = H * r; ctx.setTransform(r, 0, 0, r, 0, 0); fit();
  }
  const near = new Map();
  for (const [a, b, n] of D.links) for (const [p, q] of [[a, b], [b, a]]) { if (!near.has(p)) near.set(p, []); near.get(p).push([q, n]); }
  for (const l of near.values()) l.sort((p, q) => q[1] - p[1]);

  const outline = (x, y, pts, z) => { ctx.beginPath(); pts.forEach(([a, b], i) => (i ? ctx.lineTo(x + a * z, y + b * z) : ctx.moveTo(x + a * z, y + b * z))); ctx.closePath(); ctx.fill(); };
  const months = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

  function draw() {
    const c = THEMES[theme], X = (x) => x * k + ox, Y = (y) => y * k + oy;
    const z = Math.max(0.42, Math.pow(k, 0.7)), focus = pinned >= 0 ? pinned : hover;
    ctx.fillStyle = c.page; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = c.disc; ctx.beginPath(); ctx.arc(X(V.cx), Y(V.cy), V.r * k, 0, 7); ctx.fill();
    ctx.strokeStyle = c.line; ctx.lineWidth = 0.7; ctx.globalAlpha = 0.28;
    for (const f of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.arc(X(V.cx), Y(V.cy), V.r * k * f, 0, 7); ctx.stroke(); }
    ctx.beginPath();
    for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; ctx.moveTo(X(V.cx + Math.sin(a) * V.r * 0.04), Y(V.cy - Math.cos(a) * V.r * 0.04)); ctx.lineTo(X(V.cx + Math.sin(a) * V.r), Y(V.cy - Math.cos(a) * V.r)); }
    ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(X(V.cx), Y(V.cy), V.r * k, 0, 7); ctx.stroke();

    const frac = (clock - t0) / (t1 - t0 || 1);
    ctx.lineWidth = 3.2 * k; ctx.strokeStyle = c.text;
    D.rim.forEach((b, i) => {
      const f = (i + 0.5) / D.rim.length; if (!b) return;
      const a = f * Math.PI * 2, r0 = V.r + 5, r1 = r0 + 3 + b * 26;
      ctx.globalAlpha = f <= frac ? 0.9 : 0.18;
      ctx.beginPath(); ctx.moveTo(X(V.cx + Math.sin(a) * r0), Y(V.cy - Math.cos(a) * r0)); ctx.lineTo(X(V.cx + Math.sin(a) * r1), Y(V.cy - Math.cos(a) * r1)); ctx.stroke();
    });
    ctx.globalAlpha = 1;

    for (const [a, b, far] of D.lines) {
      if (counts[a] < 1 || counts[b] < 1) continue;
      const on = a === focus || b === focus;
      const p = S[a], q = S[b], dx = q[1] - p[1], dy = q[2] - p[2], d = Math.hypot(dx, dy) || 1;
      const ra = radius(counts[a], max, true, D.crowd) * 1.3 + 3, rb = radius(counts[b], max, true, D.crowd) * 1.3 + 3;
      if (d <= ra + rb) continue;
      ctx.strokeStyle = far ? c.far : c.line; ctx.lineWidth = on ? 2.4 : far ? 1.7 : 1.1;
      ctx.globalAlpha = Math.min(1, 0.65 + Math.max(flare[a], flare[b]) * 0.35);
      ctx.beginPath(); ctx.moveTo(X(p[1] + (dx / d) * ra), Y(p[2] + (dy / d) * ra)); ctx.lineTo(X(q[1] - (dx / d) * rb), Y(q[2] - (dy / d) * rb)); ctx.stroke();
    }
    // Strong pairs that ended up in different constellations.
    ctx.strokeStyle = c.far; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.7;
    for (const [a, b, d] of D.arcs) if (counts[a] && counts[b]) { ctx.beginPath(); ctx.moveTo(X(S[a][1]), Y(S[a][2])); ctx.quadraticCurveTo(X(d[0]), Y(d[1]), X(S[b][1]), Y(S[b][2])); ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (focus >= 0) {
      ctx.strokeStyle = c.text; ctx.lineWidth = 1;
      for (const [j] of (near.get(focus) || []).slice(0, 8)) {
        if (!counts[j]) continue;
        ctx.globalAlpha = 0.55; ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(X(S[focus][1]), Y(S[focus][2])); ctx.lineTo(X(S[j][1]), Y(S[j][2])); ctx.stroke();
      }
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    for (let i = 0; i < N; i++) {
      if (!shown(i)) continue;
      const s = S[i], x = X(s[1]), y = Y(s[2]);
      if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
      const r = radius(counts[i], max, s[4] >= 0, D.crowd), g = flare[i];
      ctx.fillStyle = ramp[Math.round(age(lastTouch[i] || t0, t0, clock) * 255)];
      if (g > 0.02) { ctx.globalAlpha = g * 0.32; ctx.beginPath(); ctx.arc(x, y, (r + 1.5 + Math.min(9, r * 1.7) * g) * z, 0, 7); ctx.fill(); }
      ctx.globalAlpha = s[4] < 0 ? 0.8 : 1;
      const pts = points(r);
      const dot = Math.max(0.5, r * z);
      // A dot this small looks the same as a square, which is much faster to draw.
      if (pts) outline(x, y, pts, z); else if (dot < 0.8) ctx.fillRect(x - dot * 0.89, y - dot * 0.89, dot * 1.78, dot * 1.78); else { ctx.beginPath(); ctx.arc(x, y, dot, 0, 7); ctx.fill(); }
      ctx.globalAlpha = 1;
      if (i === focus) { ctx.strokeStyle = c.text; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, (r * 1.35 + 5) * z, 0, 7); ctx.stroke(); }
    }
    ctx.strokeStyle = c.disc; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    const seen = (g) => D.groups[g].filter((m) => counts[m] > 0).length > 1;
    // Zoomed out, text shrinks less than the map does, so leave out a label that would touch an earlier one.
    const boxes = [];
    const label = (l, style, color) => {
      // Its distance to the star scales with the text, so it never slides onto the star.
      const scale = Math.max(0.7, Math.pow(k, 0.7)), size = l.size * scale, s = S[l.star];
      const x = X(s[1]) + (l.x - s[1]) * scale, y = Y(s[2]) + (l.y - s[2]) * scale;
      ctx.font = `${style}${size}px ${D.font}`; ctx.textAlign = l.at || 'center';
      const half = ctx.measureText(l.text).width / 2 + 2, mid = x + (l.at === 'start' ? half : l.at === 'end' ? -half : 0);
      if (boxes.some((b) => Math.abs(b[0] - mid) < b[2] + half && Math.abs(b[1] - y) < (b[3] + size) / 2)) return;
      boxes.push([mid, y, half, size]);
      ctx.strokeText(l.text, x, y); ctx.fillStyle = color; ctx.fillText(l.text, x, y);
    };
    for (const l of D.names) if (seen(l.group)) label(l, 'italic ', c.text);
    if (k > 0.5 || N <= 40) for (const l of D.files) if (counts[l.star] > (N <= 40 ? 0 : 1)) label(l, '', c.soft);
  }

  let before = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - before) / 1000); before = now;
    if (playing) {
      advance(Math.min(t1, clock + (dt * (t1 - t0)) / (film ? 14 : 24)), true);
      if (clock >= t1) setPlaying(false);
      sync();
    }
    step(dt);
    if (film) {
      paint(film.g, 1080);
      if (!playing && (film.ending += dt) > 1.5 && film.rec.state === 'recording') film.rec.stop();
    }
    if (dirty) { dirty = false; draw(); }
    requestAnimationFrame(frame);
  }
  function step(dt) {
    let any = false; const decay = Math.exp(-dt * 2.4);
    for (let i = 0; i < N; i++) if (flare[i] > 0.02) { flare[i] *= decay; any = true; } else flare[i] = 0;
    if (any) dirty = true;
  }

  // Pictures and video are painted on a separate canvas with the title included.
  function paint(target, size) {
    const keep = [W, H, k, ox, oy, ctx, pinned, hover];
    target.setTransform(size / 1080, 0, 0, size / 1080, 0, 0); size = 1080;
    W = H = size; k = size / 1250; ox = size / 2 - V.cx * k; oy = size * 0.515 - V.cy * k; ctx = target; pinned = hover = -1;
    draw();
    const c = THEMES[theme], u = size / 1000, cut = D.name.lastIndexOf('/') + 1;
    const say = (t, x, y, s, color, align) => { ctx.font = `${s * u}px ${D.font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x * u, y * u); };
    if (cut) say(D.name.slice(0, cut - 1), 28, 42, 18, c.soft, 'left');
    say(D.title.text, 28, cut ? 78 : 56, D.title.size, c.text, 'left');
    say(months(clock), 972, 48, 24, c.text, 'right');
    say(`${at.toLocaleString('en-US')} commits`, 972, 76, 17, c.soft, 'right');
    say('github.com/emptygpt/gitsky', 972, 976, 15, c.soft, 'right');
    [W, H, k, ox, oy, ctx, pinned, hover] = keep; dirty = true;
  }
  const sheet = (size) => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  function save(blob, ext) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `${D.name.replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, '-')}-sky.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  $('picture').onclick = () => { const c = sheet(2000); paint(c.getContext('2d'), 2000); c.toBlob((b) => save(b, 'png'), 'image/png'); };
  const kinds = !window.MediaRecorder ? [] : ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].filter((m) => MediaRecorder.isTypeSupported(m));
  let film = null;
  $('video').onclick = () => {
    if (film) { film.cancelled = true; film.rec.stop(); return; }
    const c = sheet(1080), g = c.getContext('2d'), chunks = [], kind = kinds[0];
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: kind, videoBitsPerSecond: 9e6 });
    const mine = film = { g, rec, cancelled: false, ending: 0 };
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => { film = null; setPlaying(false); seek(t1); sync(); $('video').textContent = 'Save video'; if (mine.cancelled) return;
      const blob = new Blob(chunks, { type: kind });
      // Some browsers claim a format and then write an empty file. Try the next one.
      if (blob.size < 5000 && kinds.length > 1) { kinds.shift(); $('video').click(); } else save(blob, kind.includes('mp4') ? 'mp4' : 'webm'); };
    seek(t0); paint(g, 1080); rec.start(); setPlaying(true); $('video').textContent = 'Stop recording';
  };
  if (!kinds.length || t1 === t0) $('video').hidden = true;
  if (t1 === t0) $('play').hidden = $('time').hidden = true;
  // Claude's artifact viewer blocks downloads, so do not offer them there.
  if (window.claude || /claude/.test(location.hostname)) $('picture').hidden = $('video').hidden = true;

  // Controls
  const time = $('time');
  function sync() {
    time.value = String(Math.round(((clock - t0) / (t1 - t0 || 1)) * 1000));
    $('date').textContent = months(clock);
    time.setAttribute('aria-valuetext', $('date').textContent);
    if (pinned >= 0 && tally) tally.textContent = touched(pinned);
  }
  function setPlaying(on) { playing = on; $('play').textContent = on ? 'Pause' : 'Replay history'; }
  $('play').onclick = () => {
    if (film) return; if (!playing && clock >= t1) seek(t0); setPlaying(!playing); };
  time.oninput = () => {
    if (film) return; setPlaying(false); seek(t0 + (Number(time.value) / 1000) * (t1 - t0)); sync(); };

  const box = $('info');
  let tally = null;
  const touched = (i) => (!full[i] ? 'Came in with a merge, with no commits of its own here' : !counts[i] ? 'Not there yet' : `${counts[i].toLocaleString('en-US')} ${counts[i] === 1 ? 'commit' : 'commits'}, last in ${months(lastTouch[i])}`);
  function describe(i) {
    box.replaceChildren();
    if (i < 0) { box.hidden = true; return; }
    const add = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; box.append(e); return e; };
    const s = S[i], cut = s[0].lastIndexOf('/') + 1;
    const title = add('p', '', 'file'); const dir = document.createElement('span'); dir.textContent = s[0].slice(0, cut); title.append(dir, s[0].slice(cut));
    tally = add('p', touched(i));
    const mates = (near.get(i) || []).slice(0, 5);
    if (mates.length) {
      add('p', 'Most often changed with', 'head');
      const ul = add('ul', '');
      for (const [j, n] of mates) {
        const li = document.createElement('li'), b = document.createElement('button');
        b.textContent = `\u2066${S[j][0]}\u2069`; b.title = S[j][0]; b.onclick = () => { pin(j); box.focus(); };
        const c = document.createElement('span'); c.textContent = `${n} times`; li.append(b, c); ul.append(li);
      }
    }
    box.hidden = false;
  }
  function pin(i) {
    if (i < 0 && box.contains(document.activeElement)) canvas.focus();
    pinned = i; describe(i); box.classList.toggle('on', i >= 0); dirty = true;
    if (i < 0) return;
    // Bring the star into view when it is off the edge or behind the panel.
    const x = S[i][1] * k + ox, y = S[i][2] * k + oy, top = box.offsetTop, right = box.offsetLeft + box.offsetWidth;
    if (x > 20 && y > 20 && x < W - 20 && y < H - 20 && (x > right + 20 || y < top - 20)) return;
    ox += W / 2 - x; oy += (right > W / 2 ? top : H) / 2 - y;
  }
  function pick(e) {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    let best = -1, dist = e.pointerType === 'touch' ? 26 : 16;
    for (let i = 0; i < N; i++) {
      if (!shown(i)) continue;
      const d = Math.hypot(S[i][1] * k + ox - x, S[i][2] * k + oy - y) - Math.min(8, radius(counts[i], max, S[i][4] >= 0, D.crowd));
      if (d < dist) { dist = d; best = i; }
    }
    return best;
  }
  const down = new Map(); let moved = 0, pinch = 0;
  function zoom(x, y, f) {
    const base = Math.min(W, H) / (2 * (V.r + pad)), next = Math.min(base * 14, Math.max(base * 0.8, k * f));
    ox = x - ((x - ox) * next) / k; oy = y - ((y - oy) * next) / k; k = next; dirty = true;
  }
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); down.set(e.pointerId, [e.clientX, e.clientY]); if (down.size === 1) moved = 0; pinch = 0; };
  canvas.onpointermove = (e) => {
    const p = down.get(e.pointerId);
    if (!p) { const h = pick(e); if (h !== hover) { hover = h; canvas.style.cursor = h >= 0 ? 'pointer' : 'grab'; if (pinned < 0) describe(h); dirty = true; } return; }
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    // Inside another page, one finger up or down scrolls that page.
    ox += dx / down.size; if (!embed || e.pointerType !== 'touch' || down.size > 1) oy += dy / down.size; dirty = true;
    if (down.size === 2) {
      const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = canvas.getBoundingClientRect();
      if (pinch) zoom((a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top, d / pinch); pinch = d;
    }
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => { const had = down.delete(e.pointerId); pinch = 0; if (had && !down.size && moved < 8 && e.type === 'pointerup') pin(pick(e)); };
  canvas.addEventListener('wheel', (e) => { if (embed && !e.ctrlKey) return; e.preventDefault(); const r = canvas.getBoundingClientRect(); zoom(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
  canvas.onkeydown = (e) => {
    const m = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
    if (m) { ox += m[0]; oy += m[1]; dirty = true; e.preventDefault(); }
    if (e.key === '+' || e.key === '=') zoom(W / 2, H / 2, 1.25);
    if (e.key === '-') zoom(W / 2, H / 2, 0.8);
    if (e.key === '0') fit();
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target !== $('find')) pin(-1); });
  $('reset').onclick = () => { fit(); pin(-1); };
  const list = $('found');
  $('find').oninput = (e) => {
    const q = e.target.value.trim().normalize().toLowerCase(); list.replaceChildren(); $('said').textContent = '';
    if (!q) return;
    const hits = []; for (let i = 0; i < N && hits.length < 8; i++) if (S[i][0].normalize().toLowerCase().includes(q)) hits.push(i);
    if (!hits.length) { const li = document.createElement('li'); li.textContent = 'No file matches'; list.append(li); }
    $('said').textContent = !hits.length ? 'No file matches' : hits.length === 8 ? 'First 8 matches' : hits.length === 1 ? '1 match' : `${hits.length} matches`;
    for (const i of hits) {
      const li = document.createElement('li'), b = document.createElement('button'); b.textContent = S[i][0];
      b.onclick = () => { if (!shown(i)) { setPlaying(false); seek(t1); sync(); } const base = Math.min(W, H) / (2 * (V.r + pad)); k = base * 2.6; ox = W / 2 - S[i][1] * k; oy = H / 2 - S[i][2] * k; pin(i); list.replaceChildren(); $('said').textContent = ''; e.target.value = ''; box.focus(); };
      li.append(b); list.append(li);
    }
  };
  $('find').onkeydown = (e) => { if (e.key === 'Enter') list.querySelector('button')?.click(); if (e.key === 'Escape') { e.target.value = ''; list.replaceChildren(); } };

  clock = t0 - 1; seek(t1);
  dark.addEventListener('change', pickTheme);
  const themeWatch = new MutationObserver(pickTheme); themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const sizeWatch = new ResizeObserver(resize); sizeWatch.observe(canvas);
  pickTheme(); resize(); sync(); draw();
  window.gitsky = { seek: (f, glow) => { seek(t0 + f * (t1 - t0), glow); sync(); }, step, draw, pin };
  if (embed && !still && t1 > t0) $('play').click();
  requestAnimationFrame(frame);
}
