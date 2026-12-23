import { VIEW } from './layout.js';
import { THEMES, age, mix, radius, points, crowding } from './look.js';
import { rim, count, farArcs } from './svg.js';
import { cells, clip } from './labels.js';
import { viewer } from './viewer.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FONT = "'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua','URW Palladio L',P052,Georgia,serif";

export function renderHtml(model, labels, { theme = null } = {}) {
  const files = count(model.stars.length, 'file'), commits = count(model.commits.length, 'commit');
  const r1 = (v) => Math.round(v * 10) / 10;
  const far = new Set(model.distant.map((l) => `${l.a},${l.b}`));
  const repo = model.name.slice(model.name.lastIndexOf('/') + 1);
  const data = {
    name: model.name, title: { text: clip(repo, 24), size: cells(repo) > 11 ? 22 : 36 }, view: VIEW, start: model.start, end: model.end, theme, font: FONT, crowd: crowding(model.stars.filter((s) => s.group < 0).length),
    stars: model.stars.map((s) => [s.file, r1(s.x), r1(s.y), s.commits, s.group]),
    commits: [...model.commits].sort((a, b) => a.t - b.t).map((c) => [c.t, ...c.files.map((f) => model.index.get(f))]),
    lines: model.groups.flatMap((g) => g.lines.map((l) => [l.a, l.b, far.has(`${l.a},${l.b}`) ? 1 : 0])),
    arcs: farArcs(model).map((l) => [l.a, l.b, l.bend.map(r1)]),
    links: [...model.links].sort((a, b) => b.together - a.together).slice(0, 4000).map((l) => [l.a, l.b, l.together]),
    groups: model.groups.map((g) => g.members),
    names: labels.names.map((l) => ({ text: l.text, size: r1(l.size), x: r1(l.x), y: r1(l.y), group: l.group, star: l.star })),
    files: labels.files.map((l) => ({ text: l.text, size: l.size, x: r1(l.x), y: r1(l.y), at: l.at, star: l.star })),
    rim: rim(model).map((v) => Math.round(v * 100) / 100),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const c = THEMES.night;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(model.name)} star map</title>
<meta name="claude:search" content="Interactive star map of the git history of ${esc(model.name)}. Each file is a star and files that change together form constellations. Replay the history, zoom, and search for a file.">
<style>
:root{--page:${c.page};--disc:${c.disc};--line:${c.line};--text:${c.text};--soft:${c.soft};--far:${c.far}}
*{box-sizing:border-box}body{margin:0;height:100vh;height:100dvh;overflow:hidden;background:var(--page);color:var(--text);font:16px/1.45 ${FONT};display:grid;grid-template:auto minmax(0,1fr) auto/minmax(0,1fr)}
header{display:flex;gap:4px 28px;align-items:baseline;padding:14px 20px 6px;flex-wrap:wrap}
h1{font-size:28px;line-height:1.1;font-weight:400;margin:0;overflow-wrap:anywhere}header p{margin:0;color:var(--soft);flex:1}
main{position:relative;min-height:0}canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab}
button,input{font:inherit;color:inherit}button{cursor:pointer}:focus-visible{outline:2px solid var(--text);outline-offset:2px}canvas:focus-visible{outline-offset:-3px}
.search{position:relative;width:230px}.search input{width:100%;height:44px;padding:0 12px;border:1px solid var(--line);background:var(--disc);border-radius:3px}.search input::placeholder{color:var(--soft);opacity:1}
#found{position:absolute;z-index:3;top:46px;right:0;width:min(420px,calc(100vw - 32px));margin:0;padding:0;list-style:none;background:var(--disc);box-shadow:0 0 0 1px var(--line)}#found:empty{display:none}#found li{padding:0 12px}#found button{display:block;width:calc(100% + 24px);margin:0 -12px;padding:10px 12px;border:0;background:none;text-align:left;overflow-wrap:anywhere}#found button:hover{background:var(--page)}
#info{position:absolute;left:20px;bottom:12px;width:min(340px,calc(100% - 40px));padding:14px 16px;background:var(--disc);box-shadow:0 0 0 1px var(--line);max-height:calc(100% - 24px);overflow:auto;pointer-events:none}#info.on{pointer-events:auto}
#info p{margin:0}#info .file{font-size:19px;line-height:1.25;overflow-wrap:anywhere}#info .file span{color:var(--soft)}#info .head{margin-top:10px;color:var(--soft)}
#info ul{list-style:none;margin:2px 0 0;padding:0}#info li{display:flex;gap:12px;align-items:baseline;justify-content:space-between}#info li span{color:var(--soft);white-space:nowrap}#info li button{border:0;background:none;padding:3px 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:rtl;text-align:left}#info li button:hover{text-decoration:underline}
footer{display:flex;gap:14px;align-items:center;padding:8px 20px 14px}footer button{height:44px;padding:0 16px;border:1px solid var(--line);background:none;border-radius:3px;white-space:nowrap}#play{background:var(--text);color:var(--page);border-color:var(--text);min-width:138px}
#time{flex:1;min-width:60px;height:44px;accent-color:var(--text)}#date{min-width:76px;font-variant-numeric:tabular-nums}
@media(max-width:600px){header{padding:12px 16px 4px}h1{font-size:23px}header p{flex-basis:100%;order:3}.search{width:auto;flex:1 0 130px}footer{padding:6px 16px 12px;gap:10px}#info{left:16px;width:calc(100% - 32px)}#play{min-width:0;padding:0 12px}}
.embed header{display:none}.embed canvas{touch-action:pan-y}.embed body{grid-template-rows:minmax(0,1fr) auto}[hidden]{display:none!important}.quiet{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}@media(max-height:480px){header{padding-top:8px}header p{display:none}.search{margin-left:auto}footer{padding:4px 20px 8px}}@media(max-width:820px){footer{flex-wrap:wrap}#time{order:-2;flex:1 1 calc(100% - 90px)}#reset{display:none}#date{order:-1}footer button{flex:1;padding:0 8px}}.embed #reset,.embed #picture,.embed #video{display:none}.embed footer button{flex:none;padding:0 14px}.embed #time{order:0;flex:1}.embed #date{order:0}
</style><script>if(location.hash==='#embed')document.documentElement.classList.add('embed')</script></head><body>
<header><h1>${esc(model.name)}</h1><p>${files}, ${commits}. Larger stars changed more often, blue ones lately, red ones long ago.${model.groups.length ? ' Lines join files that change together' : ''}${data.arcs.length || data.lines.some((l) => l[2]) ? ', red ones across folders.' : model.groups.length ? '.' : ''}</p>
<div class="search"><input id="find" type="search" placeholder="Find a file" aria-label="Find a file" autocomplete="off"><ul id="found"></ul><span id="said" class="quiet" role="status"></span></div></header>
<main><canvas id="sky" tabindex="0" role="application" aria-label="${esc(`Star map of ${model.name}: ${files}, ${commits}.${labels.names.length ? ` Constellations: ${labels.names.map((l) => l.text).join(', ')}.` : ''} Arrow keys move the map, plus and minus zoom, 0 resets. Look up a star with Find a file.`)}"></canvas><div id="info" role="region" aria-label="Chosen file" tabindex="-1" hidden></div><noscript><p style="padding:0 20px">This map needs JavaScript. File previews, such as Files on iPhone and iPad, switch it off: open the page in a browser, or look at sky-night.svg.</p></noscript></main>
<footer><button id="play">Replay history</button><input id="time" type="range" min="0" max="1000" value="1000" aria-label="Point in the project's history"><span id="date"></span><button id="reset">Reset view</button><button id="picture">Save picture</button><button id="video">Save video</button></footer>
<script>
${[age, mix, radius, points, viewer].map((f) => f.toString()).join('\n')}
viewer(${json}, ${JSON.stringify(THEMES)});
</script></body></html>
`;
}
