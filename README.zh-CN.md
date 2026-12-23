<h1 align="center">gitsky</h1>
<p align="center">把任何 git 仓库变成一张星图。<br>每个文件是一颗星，经常一起修改的文件连成星座。</p>
<p align="center"><a href="README.md">English</a> | <b>简体中文</b></p>
<p align="center"><a href="https://emptygpt.github.io/gitsky/">在浏览器里直接看 Redis、React 和 Vue 的星图</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/redis-night.svg">
  <img alt="redis 仓库的星图：1,963 个文件，12,081 次提交，22 个星座" src="docs/redis-day.svg">
</picture>

```sh
npx github:emptygpt/gitsky                 # 当前所在的仓库
npx github:emptygpt/gitsky facebook/react  # 任意公开仓库
npx github:emptygpt/gitsky check           # 这次改动是不是漏了文件？
```

需要 Node 18.3 以上和 git。零依赖，不用注册，也不上传任何内容。

运行后，`gitsky-out/` 里会有三个文件：深色星图、浅色星图和一个互动网页。图上的说明文字是英文，中文文件名可以正常显示。

## 回放历史

打开 `sky.html`，可以回放项目从第一次提交到现在的过程，也可以缩放、搜索文件，查看一个文件常和哪些文件一起改。整个网页就是一个文件，断网也能用，还能保存图片或方形短视频。

<p align="center"><img alt="redis 星图从 2009 年到 2026 年逐渐填满" src="docs/replay.gif" width="620"></p>

## 怎么看这张图

| 图上 | 仓库里 |
|---|---|
| 星星 | 仓库里现有的一个文件 |
| 星星更大 | 被更多次提交修改过 |
| 颜色由蓝到红 | 蓝色最近改过，红色很久没动 |
| 星座 | 经常在同一次提交里修改的文件 |
| 红线 | 在不同的顶层目录里，却经常一起改的文件。测试、文档和依赖清单本来就会跟着代码改，所以不算 |
| 外圈刻度 | 各个时期的提交量，从正上方开始，按时间顺时针排列 |

红线最有用：它标出从目录结构里看不出来的耦合。不是每个项目都有红线。命令行会列出关联最强的几对，比如 Redis 的 `src/config.c` 和 `redis.conf` 一起改过 138 次。

## 提醒你漏改的文件

`gitsky check` 会找出历史上和你这次改动最像的提交，看它们还改了哪些文件。没提交的改动会算进去；仓库有 `origin` 时，还没合并过去的提交也算。比如在 React 里只改了 Chrome 扩展的 manifest：

```
$ npx github:emptygpt/gitsky check

  Did you forget packages/react-devtools-extensions/edge/manifest.json?
  Of the 10 past commits most like this change, all 10 also changed packages/react-devtools-extensions/edge/manifest.json. This change does not.

  Did you forget packages/react-devtools-extensions/firefox/manifest.json?
  Of the 10 past commits most like this change, 9 also changed packages/react-devtools-extensions/firefox/manifest.json. This change does not.
```

它只是提示，而且只在规律很明显时才出现。我们拿 12 个没有参与设计的项目做了回测，每个项目取最近 1,000 次提交，下面是各项目的平均值：

- 提交原样不动时，1.9% 会收到提示。
- 故意从每次提交里去掉一个文件，6.2% 能准确指出少了哪个。
- 去掉文件后给出的提示里，76% 是对的，最差的项目是 42%。

所以，没有提示不代表没有遗漏。平时大多数改动本来就没漏，提示的准确率会比 76% 低得多：假如每十次改动有一次漏了文件，大约每四条提示只有一条是对的。完整数据、合并请求和 AI 编程助手的用法见[英文说明](README.md#catch-the-file-you-forgot)。

## 放进你的 README

新建 `.github/workflows/gitsky.yml`。它每周重画一次星图，存到单独的 `gitsky` 分支，主分支不会多出提交。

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

把这个文件提交到默认分支，否则 Actions 页面不会出现运行按钮。然后在 Actions 页面选 gitsky，点 “Run workflow” 运行一次。成功后把下面这段贴进 README，`OWNER/REPO` 换成你自己的（共两处）：

```html
<a href="https://github.com/emptygpt/gitsky">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/OWNER/REPO/gitsky/sky-night.svg">
  <img alt="这个仓库的星图" src="https://raw.githubusercontent.com/OWNER/REPO/gitsky/sky-day.svg">
</picture>
</a>
```

几种会出问题的情况：

- **私有仓库**：`raw.githubusercontent.com` 的图片显示不出来。地址改成 `https://github.com/OWNER/REPO/blob/gitsky/sky-day.svg?raw=true`（深色图同理），有权限的人登录后才能看到。
- **组织仓库**：组织如果限制了第三方 action，需要管理员放行 `emptygpt/gitsky`；如果要求固定版本，把 `@v1` 换成完整的提交 SHA。
- **分支规则**：规则如果覆盖所有分支，要把 `gitsky` 分支排除，否则推送会被拒绝。
- **定时任务停了**：公开仓库连续 60 天没有活动，GitHub 会停用定时任务，要到 Actions 页面重新启用。fork 出来的仓库默认也是停用的。
- **图没有马上更新**：图片有大约五分钟的缓存，等一会儿再刷新。

## 需要知道的

- 星星的位置没有含义，大小、颜色和连线才有。
- 星座取自改动最多的 260 个文件，最多画 22 个。
- 仓库很大时，星座以外的暗星会画得更小，SVG 最多画 3,500 颗；互动网页里是全部。
- 合并提交不计入，所以提交总数比 GitHub 上显示的少。
- 文件改名后历史会接上，跨分支也一样。用 9 个开源项目核对，有 0% 到 3% 的文件改动没能记到它现在的文件上。
- 依赖锁文件、压缩过的 JS 和 CSS，以及 `vendor`、`node_modules` 这类第三方目录不计入。
- `sky.html` 里有文件路径和提交日期，没有代码、提交说明和作者名。分享私有仓库的星图前，请先确认这些可以公开。

本项目使用 AI 编程助手 Claude 开发。方法、测试和回测脚本都在仓库里，欢迎核对。

命令选项、JavaScript 用法和原理见[英文说明](README.md)。

[MIT](LICENSE)
