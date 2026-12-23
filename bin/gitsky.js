#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { chart, check, openRepo } from '../src/index.js';
import { env } from '../src/git.js';

const HELP = `
gitsky: turn a git repository into a star map

  gitsky [repository folder | owner/repo | git URL]   draw the map
  gitsky check [base branch]                          did this change forget a file?

Options for the map

  -o, --out <dir>       where to write the files (default: ./gitsky-out)
      --name <text>     title on the map (default: from the git remote)
      --max-commits <n> read at most this many recent commits (default: 50000)
      --no-animate      leave out the twinkling in the SVG
      --open            open the interactive page when done

Options for check
      --strict          exit with code 1 when a file looks forgotten
      --json            print the result as JSON

  -v, --version
  -h, --help

The map is saved as sky-night.svg, sky-day.svg and sky.html.
Everything runs on your machine. Nothing is uploaded.
`;

const f = (v) => v.toLocaleString('en-US');
const count = (v, word) => `${f(v)} ${word}${v === 1 ? '' : 's'}`;
// File names can hold terminal codes or text that GitHub Actions reads as a command.
const show = (s) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, '?').replace(/##\[/g, '# #[');
process.stdout.on('error', () => process.exit()); // for example, piped into head
const fail = (message) => { console.error(`gitsky: ${message}`); process.exit(1); };

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      name: { type: 'string' },
      'max-commits': { type: 'string' },
      'no-animate': { type: 'boolean' },
      strict: { type: 'boolean' },
      json: { type: 'boolean' },
      open: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
} catch (e) { fail(`${e.message}\nRun gitsky --help for the options.`); }

const { values, positionals } = args;
values.out ??= 'gitsky-out';
values['max-commits'] ??= '50000';
if (values.help) { console.log(HELP); process.exit(0); }
if (values.version) { console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version); process.exit(0); }
if (positionals[0] === 'check') {
  if (positionals.length > 2) fail('check takes one base branch at most.');
  try {
    const base = positionals[1] ?? null;
    const result = await check(openRepo('.').dir, { base });
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else report(result);
    // Let the process end by itself: exiting now would cut long output off in a pipe.
    process.exitCode = values.strict && result.missing.length ? 1 : 0;
  } catch (e) { fail(e.message); }
} else await map();

function report({ changed, missing, commits, base, enough, shallow, tooBig }) {
  if (shallow) console.log('This is a shallow clone, so there is little history to learn from. Run "git fetch --unshallow" first.');
  if (!changed.length) return console.log(base ? `Nothing has changed since ${base}.` : 'Nothing has changed. To check commits you already made, name the branch they started from: gitsky check main');
  if (tooBig) return console.log(`${changed.length} files changed. That is too many to say which one is missing.`);
  if (!missing.length && !enough) return console.log(`Too little history to judge: ${count(commits, 'commit')} so far.`);
  if (!missing.length) return console.log(`Nothing stands out, going by the last ${count(commits, 'commit')}. This check misses most forgotten files, so still look yourself.`);
  const clean = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  for (const m of missing) {
    const why = `Of the ${m.of} past commits most like this change, ${m.together === m.of ? `all ${m.of}` : m.together} also changed ${m.file}. This change does not.`;
    if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Possibly forgotten file::${clean(why)}`);
    else console.log(`\n  Did you forget ${show(m.file)}?\n  ${show(why)}`);
  }
  if (!process.env.GITHUB_ACTIONS) console.log();
}

async function map() {
  if (values.strict || values.json) fail('--strict and --json belong to "gitsky check".');
  if (positionals.length > 1) fail('give one repository at a time.');
  const maxCommits = Number(values['max-commits']);
  if (!Number.isInteger(maxCommits) || maxCommits < 1) fail('--max-commits needs a whole number above 0.');

  try {
    const sky = await chart(positionals[0] ?? '.', { name: values.name, maxCommits });
    const { model } = sky;
    const here = path.resolve(positionals[0] ?? '.');
    if (sky.dir && realpathSync.native(here) !== realpathSync.native(sky.dir)) console.log(`\n  Mapping the whole repository at ${show(sky.dir)}`);
    const out = path.resolve(values.out);
    // A repository could contain a link here that points at one of your own files.
    if (lstatSync(out, { throwIfNoEntry: false })?.isSymbolicLink()) fail(`${out} is a symbolic link. Choose another folder with --out.`);
    const fresh = !existsSync(out);
    mkdirSync(out, { recursive: true });
    const save = (file, data) => { const p = path.join(out, file); rmSync(p, { force: true }); writeFileSync(p, data, { flag: 'wx' }); };
    const animate = !values['no-animate'];
    save('sky-night.svg', sky.svg({ theme: 'night', animate }));
    save('sky-day.svg', sky.svg({ theme: 'day', animate }));
    save('sky.html', sky.html());
    // Keep the default folder out of the user's next commit.
    if (fresh && values.out === 'gitsky-out') save('.gitignore', '*\n');

    console.log(`\n  ${show(model.name)}: ${count(model.stars.length, 'star')}, ${count(model.groups.length, 'constellation')}, ${count(model.commits.length, 'commit')}\n`);
    if (model.stars[0]?.commits) console.log(`  Brightest star   ${show(model.stars[0].file)} (${count(model.stars[0].commits, 'commit')})`);
    if (model.distant.length) {
      console.log('\n  Far apart in the tree, but they change together:');
      for (const l of model.distant.slice(0, 5)) console.log(`    - ${show(model.stars[l.a].file)}  +  ${show(model.stars[l.b].file)}  (${l.together} commits)`);
    }
    if (!model.groups.length) console.log('\n  No constellations yet. They appear once files have changed together a few times.');
    if (model.truncated) console.log(`\n  Only the newest ${count(maxCommits, 'commit')} ${maxCommits === 1 ? 'was' : 'were'} read. Raise --max-commits for more.`);
    if (sky.shallow) console.log('\n  This is a shallow clone, so most of the history is missing.\n  Run "git fetch --unshallow" first for the full sky.');
    const page = path.join(out, 'sky.html');
    console.log(`\n  Saved to ${path.relative(process.cwd(), out) || '.'}: sky-night.svg, sky-day.svg, sky.html\n`);
    if (values.open) {
      const [cmd, a] = process.platform === 'darwin' ? ['open', [page]] : process.platform === 'win32' ? [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'), [page]] : ['xdg-open', [page]];
      spawn(cmd, a, { detached: true, stdio: 'ignore', env }).on('error', () => {}).unref();
    }
  } catch (e) {
    fail(e.message);
  }
}
