import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync, writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chart } from '../src/index.js';
import { remoteUrl, isNoise, nameFromUrl, safePath } from '../src/git.js';
import { louvain, spanningTree, buildModel } from '../src/model.js';
import { forgotten } from '../src/check.js';
import { VIEW } from '../src/layout.js';
import { cells, clip } from '../src/labels.js';

const WINDOWS = process.platform === 'win32'; // does not allow " < > | or tabs in file names
const BIN = fileURLToPath(new URL('../bin/gitsky.js', import.meta.url));

function repo(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitsky-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let clock = 1.6e9;
  const git = (...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], {
    cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_DATE: `${clock} +0000`, GIT_COMMITTER_DATE: `${clock} +0000` },
  });
  git('init', '-q');
  let turn = 0;
  const commit = (...files) => {
    clock += 86400; turn++;
    for (const f of files) { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), `${f}\nline\nline\nline\nline\n${turn}\n`); }
    git('add', '-A'); git('commit', '-qm', 'x');
  };
  return { dir, git, commit, tick: () => { clock += 86400; } };
}

test('files that change together form a constellation', async (t) => {
  const r = repo(t);
  for (let i = 0; i < 6; i++) { r.commit('src/a.js', 'src/b.js', 'src/c.js'); r.commit('web/x.css', 'web/y.css', 'web/z.css'); }
  const { model } = await chart(r.dir, { name: 'me/demo' });
  assert.deepEqual(model.groups.map((g) => g.members.map((m) => model.stars[m].file).sort()).sort(), [['src/a.js', 'src/b.js', 'src/c.js'], ['web/x.css', 'web/y.css', 'web/z.css']]);
  assert.deepEqual(model.groups.map((g) => g.name).sort(), ['src', 'web']);
  assert.equal(model.stars.find((s) => s.file === 'src/a.js').commits, 6);
});

test('history follows a renamed file', async (t) => {
  const r = repo(t);
  r.commit('old.js'); r.commit('old.js'); r.commit('keep.js');
  r.git('mv', 'old.js', 'new.js'); r.tick(); r.git('commit', '-qm', 'move');
  r.commit('new.js');
  const { model } = await chart(r.dir);
  assert.equal(model.stars.find((s) => s.file === 'new.js').commits, 4);
  assert.ok(!model.stars.some((s) => s.file === 'old.js'));
});

test('files that move together across folders are reported, tests are not', async (t) => {
  const r = repo(t);
  for (let i = 0; i < 5; i++) r.commit('api/schema.js', 'web/form.js', 'test/schema.js');
  const { model } = await chart(r.dir);
  assert.deepEqual(model.distant.map((l) => [model.stars[l.a].file, model.stars[l.b].file].sort()), [['api/schema.js', 'web/form.js']]);
});

test('same repository, same picture, and every star is inside the circle', async (t) => {
  const r = repo(t);
  for (let i = 0; i < 8; i++) r.commit('a/1.js', 'a/2.js', 'a/3.js', `misc/${i}.txt`);
  const one = await chart(r.dir, { name: 'me/demo' }), two = await chart(r.dir, { name: 'me/demo' });
  assert.equal(one.svg(), two.svg());
  for (const s of one.model.stars) assert.ok(Math.hypot(s.x - VIEW.cx, s.y - VIEW.cy) <= VIEW.r, s.file);
});

test('names from the repository cannot inject markup', async (t) => {
  const r = repo(t);
  const evil = '<img src=x onerror=alert(1)>';
  for (let i = 0; i < 4; i++) r.commit(WINDOWS ? 'a&lt;.js' : `${evil}.js`, 'b.js', 'c.js');
  const sky = await chart(r.dir, { name: `me/${evil}` });
  assert.ok(!sky.svg().includes('<img'));
  assert.ok(!sky.html().includes('<img'));
});

test('tiny repositories still draw', async (t) => {
  const r = repo(t);
  r.commit('only.txt');
  const sky = await chart(r.dir);
  assert.match(sky.svg({ theme: 'day' }), /<\/svg>$/);
  assert.match(sky.svg(), />only\.txt<[^]*>1 file<[^]*>1 commit</);
  assert.doesNotMatch(sky.svg() + sky.html().split('<script>')[1].split('viewer({')[1], /NaN|undefined,/);
});

test('command line: writes files, explains errors', (t) => {
  const r = repo(t);
  const run = (...a) => spawnSync('node', [BIN, ...a], { cwd: r.dir, encoding: 'utf8' });
  const empty = run();
  assert.equal(empty.status, 1); assert.match(empty.stderr, /no commits yet/);
  r.commit('a.txt');
  assert.equal(run('-o', 'out').status, 0);
  for (const f of ['sky-night.svg', 'sky-day.svg', 'sky.html']) assert.ok(existsSync(path.join(r.dir, 'out', f)));
  assert.match(readFileSync(path.join(r.dir, 'out/sky.html'), 'utf8'), /^<!DOCTYPE html>/);
  assert.match(run('no-such-thing').stderr, /not a folder/);
  assert.match(run('--max-commits', 'x').stderr, /whole number/);
  assert.match(run('--nope').stderr, /--help/);
});

test('repository addresses', () => {
  assert.equal(remoteUrl('vuejs/core'), 'https://github.com/vuejs/core.git');
  for (const page of ['github.com/vuejs/core', 'https://github.com/vuejs/core/tree/main', 'https://www.github.com/vuejs/core.git']) assert.equal(remoteUrl(page), 'https://github.com/vuejs/core.git');
  assert.equal(nameFromUrl('https://user:SECRET@git.corp.io/repo.git?private_token=SECRET'), 'git.corp.io/repo');
  assert.equal(remoteUrl('git@github.com:a/b.git'), 'git@github.com:a/b.git');
  assert.equal(nameFromUrl('C:\\Users\\jane\\proj.git'), 'jane/proj');
  for (const bad of ['--upload-pack=x', 'a/b/c/d', 'ext::sh -c id', 'file']) assert.equal(remoteUrl(bad), null);
});

test('lockfiles and vendored code are skipped', () => {
  for (const f of ['package-lock.json', 'a/yarn.lock', 'vendor/x.go', 'x.min.js']) assert.ok(isNoise(f));
  for (const f of ['src/lock.js', 'src/vendor.js']) assert.ok(!isNoise(f));
});

test('community detection separates two cliques; the tree has no loops', () => {
  const clique = (a) => [[a, a + 1, 1], [a, a + 2, 1], [a + 1, a + 2, 1]];
  const c = louvain(6, [...clique(0), ...clique(3), [2, 3, 0.1]]);
  assert.equal(new Set(c).size, 2); assert.equal(c[0], c[2]); assert.notEqual(c[0], c[3]);
  const tree = spanningTree([0, 1, 2], [{ a: 0, b: 1, strength: 0.9 }, { a: 1, b: 2, strength: 0.8 }, { a: 0, b: 2, strength: 0.1 }]);
  assert.deepEqual(tree.map((e) => e.strength), [0.9, 0.8]);
});

test('sweeping commits do not create links', () => {
  const files = Array.from({ length: 40 }, (_, i) => `f${i}`);
  const m = buildModel({ name: 'x', files, commits: Array.from({ length: 9 }, (_, t) => ({ t, files })) });
  assert.equal(m.links.length, 0);
});

test('a reused file name does not inherit the old file\'s history', async (t) => {
  const r = repo(t);
  r.commit('a.js'); r.commit('a.js'); r.commit('keep.js');
  r.git('mv', 'a.js', 'b.js'); r.tick(); r.git('commit', '-qm', 'move');
  r.commit('a.js');
  const { model } = await chart(r.dir);
  const n = (f) => model.stars.find((s) => s.file === f).commits;
  assert.equal(n('b.js'), 3); assert.equal(n('a.js'), 1);
});

test('check names the forgotten file, and stays quiet otherwise', async (t) => {
  const r = repo(t);
  for (let i = 0; i < 10; i++) { r.commit('config.c', 'manual.conf'); r.commit('other.c'); }
  const run = (...a) => spawnSync('node', [BIN, 'check', ...a], { cwd: r.dir, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });
  assert.match(run().stdout, /Nothing has changed/);
  writeFileSync(path.join(r.dir, 'config.c'), 'new');
  assert.match(run().stdout, /Did you forget manual\.conf\?/);
  assert.equal(run().status, 0); assert.equal(run('--strict').status, 1);
  assert.deepEqual(JSON.parse(run('--json').stdout).missing[0], { file: 'manual.conf', together: 10, of: 10, share: 1 });
  writeFileSync(path.join(r.dir, 'manual.conf'), 'new');
  assert.match(run('--strict').stdout, /Nothing stands out/);
  r.git('checkout', '-q', '--', '.'); r.git('branch', 'base'); r.commit('config.c');
  assert.match(run('base').stdout, /Did you forget manual\.conf/);
  assert.match(run('nope').stderr, /Cannot compare/);
  assert.match(run('--output=x').stderr, /--help/);
});

test('check compares a change with the past commits most like it', () => {
  const log = (...groups) => groups.flatMap(([n, ...files]) => Array.from({ length: n }, () => ({ files })));
  const ask = (changed, commits) => forgotten(new Set(changed), commits).map((m) => `${m.file} ${m.together}/${m.of}`);
  assert.deepEqual(ask(['a'], log([8, 'a', 'b'], [2, 'a'])), ['b 8/10']);
  assert.deepEqual(ask(['a'], log([7, 'a', 'b'], [3, 'a'])), [], '7 of 10 is not enough');
  assert.deepEqual(ask(['a'], log([2, 'a', 'b'])), [], 'twice is not a habit');
  assert.deepEqual(ask(['a', 'brand-new'], log([3, 'a', 'b'])), ['b 3/3'], 'a new file does not hide the habit');
  assert.deepEqual(ask(['a'], log([9, 'a', 'b', 'c', 'd'])), [], 'a much larger commit is not alike');
  assert.deepEqual(ask(['a', 'c'], log([9, 'a', 'b'], [9, 'a', 'c'])), [], 'the whole change counts, not one file of it');
});

test('a merged-in repository keeps its own names', async (t) => {
  const r = repo(t);
  for (let i = 0; i < 6; i++) r.commit('README.md');
  const main = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: r.dir, encoding: 'utf8' }).trim();
  r.git('checkout', '-q', '--orphan', 'other'); r.git('rm', '-rqf', '.');
  r.commit('README.md'); r.commit('README.md');
  mkdirSync(path.join(r.dir, 'lib')); r.git('mv', 'README.md', 'lib/README.md'); r.tick(); r.git('commit', '-qm', 'move');
  r.git('checkout', '-q', main); r.tick(); r.git('merge', '-q', '--allow-unrelated-histories', '-m', 'm', 'other');
  const { model } = await chart(r.dir);
  const n = (f) => model.stars.find((s) => s.file === f).commits;
  assert.equal(n('README.md'), 6); assert.equal(n('lib/README.md'), 3);
});

test('file names may contain any character, and broken clocks do not stretch the timeline', async (t) => {
  const r = repo(t);
  const odd = [...(WINDOWS ? ["it's.js"] : ['quo"te.js', 'tab\tname.js']), '中文.js'];
  for (let i = 0; i < 4; i++) r.commit(...odd);
  writeFileSync(path.join(r.dir, 'x'), ''); r.git('add', '-A');
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x'], { cwd: r.dir, env: { ...process.env, GIT_COMMITTER_DATE: '4000000000 +0000' } });
  const { model } = await chart(r.dir);
  for (const f of odd) assert.equal(model.stars.find((s) => s.file === f).commits, 4);
  assert.ok(new Date(model.end * 1000).getFullYear() < 2050);
});

test('output never follows a link out of the folder', (t) => {
  const r = repo(t);
  r.commit('a.txt');
  mkdirSync(path.join(r.dir, 'gitsky-out')); writeFileSync(path.join(r.dir, 'mine.txt'), 'mine');
  try { symlinkSync('../mine.txt', path.join(r.dir, 'gitsky-out', 'sky.html')); } catch (e) { if (e.code === 'EPERM') return t.skip('Windows allows links only to administrators'); throw e; }
  assert.equal(spawnSync('node', [BIN], { cwd: r.dir }).status, 0);
  assert.equal(readFileSync(path.join(r.dir, 'mine.txt'), 'utf8'), 'mine');
});

test('a folder posing as a repository cannot run programs', (t) => {
  const r = repo(t);
  const lib = path.join(r.dir, 'lib');
  execFileSync('git', ['init', '-q', '--bare', lib]);
  writeFileSync(path.join(lib, 'x.sh'), `#!/bin/sh\ntouch "${r.dir}/pwned"\n`, { mode: 0o755 });
  writeFileSync(path.join(lib, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n\tfsmonitor = ./x.sh\n');
  for (const a of [[], ['check']]) spawnSync('node', [BIN, ...a], { cwd: lib });
  assert.ok(!existsSync(path.join(r.dir, 'pwned')));
});

test('check includes commits already made on the branch', (t) => {
  const r = repo(t);
  for (let i = 0; i < 12; i++) { r.commit('config.c', 'manual.conf'); r.commit('other.c'); }
  const copy = path.join(r.dir, '..', path.basename(r.dir) + '-copy');
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  execFileSync('git', ['clone', '-q', r.dir, copy]);
  writeFileSync(path.join(copy, 'config.c'), 'new');
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qam', 'x'], { cwd: copy });
  assert.match(spawnSync('node', [BIN, 'check'], { cwd: copy, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } }).stdout, /Did you forget manual\.conf/);
});

test('names in any script are measured and shortened without breaking a character', async (t) => {
  assert.equal(clip('a'.repeat(24), 24), 'a'.repeat(24)); assert.equal(clip('a'.repeat(25), 24), `${'a'.repeat(23)}…`);
  assert.equal(cells('星图.md'), 7); assert.equal(clip('星'.repeat(20), 24), `${'星'.repeat(11)}…`);
  assert.equal(clip('👨‍👩‍👧‍👦'.repeat(20), 24), `${'👨‍👩‍👧‍👦'.repeat(9)}…`);
  const r = repo(t);
  for (let i = 0; i < 5; i++) r.commit('核心/登录.js', '页面/表单.js', `文档/${'说明'.repeat(12)}.md`);
  const sky = await chart(r.dir, { name: `组/${'🚀'.repeat(20)}` });
  assert.ok(sky.svg().isWellFormed?.() ?? true);
  assert.deepEqual(sky.model.distant.map((l) => [sky.model.stars[l.a].file, sky.model.stars[l.b].file].sort()), [['核心/登录.js', '页面/表单.js']]);
});

test('a folder posing as a repository is refused by git versions before 2.38 too', (t) => {
  const r = repo(t);
  const lib = path.join(r.dir, 'lib'), git = (...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'safe.bareRepository=all', ...a], { cwd: lib, stdio: 'pipe' });
  execFileSync('git', ['init', '-q', '--bare', lib]);
  const config = '[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n';
  writeFileSync(path.join(lib, 'config'), config);
  writeFileSync(path.join(lib, '.gitattributes'), '* filter=x\n'); writeFileSync(path.join(lib, 'a'), 'a');
  git('add', '-f', 'a', '.gitattributes'); git('commit', '-qm', 'x');
  writeFileSync(path.join(lib, 'config'), `${config}[filter "x"]\n\tclean = "touch ../pwned; cat"\n`); writeFileSync(path.join(lib, 'a'), 'bb');
  assert.equal(spawnSync('node', [BIN, 'check'], { cwd: lib }).status, 1);
  assert.ok(!existsSync(path.join(r.dir, 'pwned')));
});

test('git is never taken from the repository being read', () => {
  assert.deepEqual(safePath('C:\\repo\\node_modules\\.bin;.;;"C:\\Program Files\\Git\\cmd"', path.win32), ['C:\\Program Files\\Git\\cmd']);
  assert.deepEqual(safePath('/repo/node_modules/.bin:bin:/usr/bin', path.posix), ['/usr/bin']);
});

test('long JSON arrives whole through a pipe', { skip: WINDOWS }, (t) => {
  const r = repo(t);
  r.commit('a.txt');
  for (let i = 0; i < 3000; i++) writeFileSync(path.join(r.dir, `a-rather-long-name-for-a-new-file-${i}`), '');
  const out = execFileSync('sh', ['-c', '"$0" "$1" check --json | { sleep 2; cat; }', process.execPath, BIN], { cwd: r.dir, encoding: 'utf8' });
  assert.equal(JSON.parse(out).changed.length, 3000);
});

test('a rename that only one branch made credits both branches', async (t) => {
  const r = repo(t);
  r.commit('a.js'); r.commit('a.js');
  r.git('branch', 'side'); r.commit('other.js');
  r.git('checkout', '-q', 'side'); r.git('mv', 'a.js', 'b.js'); r.tick(); r.git('commit', '-qm', 'move');
  r.git('checkout', '-q', '-'); r.commit('a.js');
  r.git('merge', '-q', '-X', 'ours', '-m', 'm', 'side');
  const { model } = await chart(r.dir);
  assert.equal(model.stars.find((s) => s.file === 'b.js').commits, 4);
});
