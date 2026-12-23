<h1 align="center">gitsky</h1>
<p align="center">Turn any git repository into a star map.<br>Every file is a star. Files that change together form constellations.</p>
<p align="center"><b>English</b> | <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="https://emptygpt.github.io/gitsky/">Explore Redis, React and Vue in your browser</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/redis-night.svg">
  <img alt="Star map of the redis repository: 1,963 files and 12,081 commits, drawn as 22 constellations" src="docs/redis-day.svg">
</picture>

```sh
npx github:emptygpt/gitsky                 # the repository you are in
npx github:emptygpt/gitsky facebook/react  # any public one
npx github:emptygpt/gitsky check           # did my change forget a file?
```

You need Node 18.3 or later and git. There are no dependencies and no account, and nothing is uploaded.

You get three files in `gitsky-out/`: a night map, a day map, and an interactive page.

## Replay the history

Open `sky.html` to watch the project grow, zoom in, search for a file, and see what usually changes with it. It is a single file that works offline, and it can save a picture or a short square video to share.

<p align="center"><img alt="The redis star map filling up from 2009 to 2026" src="docs/replay.gif" width="620"></p>

## Reading the map

| On the map | In your repository |
|---|---|
| Star | A file that exists today |
| Larger star | Changed in more commits |
| Blue to red | Changed lately, to long untouched |
| Constellation | Files that keep changing in the same commits |
| Red line | Files in different top-level folders that change together. Tests, docs and manifests are left out, because they are expected to follow the code |
| Ticks around the edge | Commits over the project's life, clockwise from the top |

The red lines show coupling that the folder structure hides. Not every project has any. The command prints the strongest ones:

```
$ npx github:emptygpt/gitsky redis/redis

  redis/redis: 1,963 stars, 22 constellations, 12,081 commits

  Brightest star   src/server.h (1,081 commits)

  Far apart in the tree, but they change together:
    - src/config.c  +  redis.conf  (138 commits)
    - src/redismodule.h  +  runtest-moduleapi  (34 commits)
    ...
```

## Catch the file you forgot

`gitsky check` compares your change with the past commits most like it. That covers uncommitted work and, when the repository has an `origin`, commits you have not merged there yet. This is React after editing only the Chrome extension's manifest:

```
$ npx github:emptygpt/gitsky check

  Did you forget packages/react-devtools-extensions/edge/manifest.json?
  Of the 10 past commits most like this change, all 10 also changed packages/react-devtools-extensions/edge/manifest.json. This change does not.

  Did you forget packages/react-devtools-extensions/firefox/manifest.json?
  Of the 10 past commits most like this change, 9 also changed packages/react-devtools-extensions/firefox/manifest.json. This change does not.
```

It is a hint, not a linter, and it stays quiet unless the pattern is strong. It typically notices a missing test, a header, or one of several near-copies. It will miss most forgotten files, so silence does not mean your change is complete.

These twelve projects were not used while designing it. We replayed the last 1,000 commits of each, judging every commit only by what came before it. Then we took one file out of each commit and asked what was missing.

| Project | Warns about commits left as they were | Names the removed file | Right when it speaks about a removed file |
|---|---|---|---|
| symfony/symfony | 4.0% | 24.3% | 93.2% |
| jekyll/jekyll | 0.3% | 5.1% | 89.7% |
| vitejs/vite | 1.8% | 7.2% | 86.7% |
| neovim/neovim | 3.5% | 9.8% | 86.1% |
| hashicorp/terraform | 2.9% | 7.9% | 83.4% |
| spring-projects/spring-boot | 1.1% | 2.9% | 81.0% |
| gin-gonic/gin | 1.4% | 3.7% | 79.7% |
| BurntSushi/ripgrep | 0.5% | 4.2% | 78.9% |
| scikit-learn/scikit-learn | 2.4% | 4.8% | 75.4% |
| curl/curl | 1.9% | 2.5% | 63.4% |
| sveltejs/svelte | 0.8% | 0.9% | 51.9% |
| pandas-dev/pandas | 2.4% | 1.1% | 41.8% |

The last column assumes a file really is missing. Most changes forget nothing, so expect fewer of the warnings you see to be right: about one in four, if one change in ten forgets a file. Run `node scripts/backtest.js owner/repo` in a clone of this repository to test it on yours.

In a pull request, `check` writes its findings as GitHub warnings:

```yaml
name: forgotten files
on: pull_request
permissions: { contents: read }
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { fetch-depth: 0 }
      - run: npx --yes github:emptygpt/gitsky check "origin/$GITHUB_BASE_REF"
```

Working with a coding agent? Add "run `npx github:emptygpt/gitsky check` before you finish" to its instructions. `--json` gives it structured output.

## Put it in your README

Add `.github/workflows/gitsky.yml`. It redraws the map every week and stores it on a separate `gitsky` branch, so your main history stays clean.

```yaml
name: gitsky
on:
  schedule: [{ cron: "17 4 * * 1" }]
  workflow_dispatch:
permissions:
  contents: write
concurrency: gitsky
jobs:
  sky:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { fetch-depth: 0 }
      - uses: emptygpt/gitsky@main
```

Commit it to your default branch, or the Actions tab will not offer to run it. Run it once from there, then paste this with your own `OWNER/REPO`, in both places:

```html
<a href="https://github.com/emptygpt/gitsky">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/OWNER/REPO/gitsky/sky-night.svg">
  <img alt="Star map of this repository" src="https://raw.githubusercontent.com/OWNER/REPO/gitsky/sky-day.svg">
</picture>
</a>
```

When something is off:

- **Private repository**: images from `raw.githubusercontent.com` do not load. Use `https://github.com/OWNER/REPO/blob/gitsky/sky-day.svg?raw=true`, and the same for the night map. Only signed-in people with access will see them.
- **Organization**: if it limits third-party actions, an owner has to allow `emptygpt/gitsky`. If it requires pinned actions, replace `@v1` with a full commit SHA.
- **Branch rules**: a rule that covers every branch has to leave out `gitsky`, or the push is refused.
- **The schedule stopped**: GitHub turns schedules off after 60 days without activity in a public repository, and in new forks. Turn it on again from the Actions tab.
- **The picture is old**: images are cached for about five minutes.

## More skies

<p>
  <img alt="Star map of facebook/react at night" src="docs/react-night.svg" width="49%">
  <img alt="Star map of vuejs/core by day" src="docs/vue-day.svg" width="49%">
</p>

## Options

```
gitsky [repository folder | owner/repo | git URL]   draw the map
gitsky check [base branch]                          did this change forget a file?

  -o, --out <dir>       where to write the files (default: ./gitsky-out)
      --name <text>     title on the map (default: from the git remote)
      --max-commits <n> read at most this many recent commits (default: 50000)
      --no-animate      leave out the twinkling in the SVG
      --open            open the interactive page when done
      --strict          check: exit with code 1 when a file looks forgotten
      --json            check: print the result as JSON
```

From JavaScript, after `npm install github:emptygpt/gitsky`, in an `.mjs` file:

```js
import { chart } from 'gitsky';
const sky = await chart('.');
sky.svg({ theme: 'night' });
sky.html();
sky.model.distant; // hidden coupling, strongest first
```

## How it works

1. Read `git log` and follow renames. Remote repositories are cloned without file contents, so only the history is downloaded.
2. For each pair of files, divide the commits that touched both by the commits that touched either. Commits touching more than 30 files are skipped, because a reformat says nothing about which files belong together.
   Manifests and changelogs are skipped too, because every release touches them.
3. Find groups with Louvain community detection, and draw each group's strongest links as a tree.
4. Lay it out with a seed taken from the repository's name, so the same history always gives the same sky.

`check` works differently. A past commit is like your change when they share at least half their files, leaving room for the one that may be missing. It takes the 10 closest and names at most two files that nearly all of them touched.

Good to know:

- A star's position has no meaning. Its size, colour and lines do.
- Constellations come from the 260 most changed files, and at most 22 are drawn.
- In big repositories, faint stars outside constellations are drawn smaller, and the SVG shows at most 3,500 of them. The interactive page has them all.
- Renames in remote repositories are followed only when the content did not change. Run gitsky inside a full clone to follow edited renames too.
- Merge commits are not counted, so the total is lower than on GitHub. When another repository was merged in, its files keep their own history.
- History follows renames across branches. In nine large projects, 0 to 3% of file changes could not be matched to a file of today that they belong to.
- History follows renames, across branches too. Checked on nine open-source projects, 0 to 3% of file changes were not credited to the file they belong to today.
- A few impossible dates, such as 1970, are moved to the edge of the real history.
- Lockfiles, minified files and vendored folders are left out.
- `sky.html` contains your file paths and commit dates, but no code, messages or author names. Keep that in mind before sharing the map of a private repository.

## Related work

[Gource](https://github.com/acaudwell/Gource) animates a repository's history. [code-maat](https://github.com/adamtornhill/code-maat) and [CodeScene](https://codescene.com) analyse which files change together, and CodeScene also warns when an expected file is missing. Suggesting missing files from history goes back at least to [ROSE](https://www.st.cs.uni-saarland.de/papers/icse2004/?lang=en) (Zimmermann and others, 2004), and [forgot](https://github.com/vijay-kapse/forgot) is a similar command line check. gitsky puts a map you can embed and a small local check in one command.

## Contributing

This project was built with Claude, an AI coding assistant. The method, the tests and the accuracy script are all here, so please check them.

Bug reports are welcome. Please include the command, what it printed, and the repository if it is public. `npm test` runs everything, and there is nothing to install.

[MIT](LICENSE)
