# Lincoln Zhou 的博客

[首页](https://blog.lincolnzhou.us/) · [游记](https://blog.lincolnzhou.us/travel/) · [技术](https://blog.lincolnzhou.us/tech/) · [关于](https://blog.lincolnzhou.us/about/) · [Atom](https://blog.lincolnzhou.us/feed.xml)

在 `astro` 分支写文章、改样式。GitHub Pages 从 `master` 根目录发布静态文件。[archive/jekyll-2022](https://github.com/Lincoln-Zhou/Lincoln-Zhou.github.io/tree/archive/jekyll-2022) 保留迁移前的版本。

博客使用 [blog.lincolnzhou.us](https://blog.lincolnzhou.us/)，[public/CNAME](public/CNAME) 会随每次构建发布到 `master` 根目录。Cloudflare 中的 `blog` 记录以 CNAME 指向 `lincoln-zhou.github.io`，选择 DNS only。`img.lincolnzhou.us` 单独绑定 R2。

## 本地编辑器

使用 Node.js 24 和 Git。第一次在本机运行以下命令。

```sh
git clone -b astro https://github.com/Lincoln-Zhou/Lincoln-Zhou.github.io.git
cd Lincoln-Zhou.github.io
npm ci
npm run editor
```

打开终端显示的本机网址，在「新建文章」里写 Markdown、拖入照片、调整排版并预览。点击「发布」可以先离线检查，确认后再上传新照片并更新 GitHub Pages。尚未配置 R2 时可直接用 GitHub Pages 存图。

[写作、预览、草稿备份和发布说明](editor/README.md)

## 命令行预览

也可以使用 Astro 原有的开发服务器查看整个站点。

```sh
git clone -b astro https://github.com/Lincoln-Zhou/Lincoln-Zhou.github.io.git
cd Lincoln-Zhou.github.io
npm ci
npm run dev
```

打开终端显示的本地网址。`npm run dev` 会展示草稿，文章标题上方有草稿标记。`npm run build` 会排除草稿并检查页面和图片，用 `npm run preview` 查看发布结果。

## 写一篇文章

在 [src/content/posts](src/content/posts) 新建 Markdown 文件，摄影游记可用 MDX 插入照片组件。技术文章可从下面的例子开始。

```md
---
title: "文章标题"
slug: "first-note"
date: "2026-12-23"
section: tech
topic: "工具"
description: "一句话摘要。"
draft: true
---

从这里开始写正文。
```

- `slug` 是文章的独立网址，例如 `/first-note/`。大小写会保留。发布后尽量保持不变。
- `section` 选 `tech` 或 `travel`，`topic` 是自由填写的主题或地点。英文正文用 `lang: en`，默认中文。
- `cover` 填照片编号，同时填写 `coverAlt`。首页优先展示设有 `featured: true` 和封面的最新文章。可用 `headline` 缩短首页主标题，用 `subtitle` 添加副标题。
- 准备发布时把 `draft` 改为 `false`。日期用于排序，未来日期不会延迟发布。仓库公开，提交过的草稿源码也能被读到。私密稿可先写在 Git 忽略的 `.drafts/` 目录中。
- [关于页](src/pages/about.astro)、[页眉与页脚](src/layouts/Site.astro)、[排版](src/styles/global.css) 可单独修改。

## 摄影游记

把已选片、调色、裁切的 JPEG 等放在本地 `originals/kyushu/`，保留自己的原始文件备份。模板使用 `runway.jpg`、`flight.jpg`、`left.jpg`、`right.jpg`，也可换成其他相册和文件名。

```sh
npm run photos -- prepare kyushu ./originals/kyushu
npm run photos -- upload kyushu --dry-run
cp examples/first-trip.mdx src/content/posts/kyushu.mdx
```

第一条命令读取该目录中的 JPEG、PNG、WebP 和 AVIF。工具会校正方向、移除 EXIF 和定位信息，按原比例导出 WebP，长边最多 2880 像素，按需生成 480、1280、1920 像素版本。小图不会被放大导出。第二条只在本地核对文件、校验值和体积。

相册名用小写英文、数字和短横线。照片编号为 `相册名/文件名`，去掉扩展名，保留大小写，空格会转为短横线。再加照片时对完整相册重跑命令。尺寸清单写在 `src/content/albums/kyushu.json`，导出文件写在 `public/photographs/kyushu/`。

编辑器和命令行会从原图的 EXIF 读取相机型号、镜头、焦距、光圈、曝光时间和 ISO。可用的参数会随相册清单公开，读者点开大图后可用 ⓘ 显示或隐藏。WebP 本身不含原始 EXIF，清单不记录定位和序列号。如需省略参数，导入已移除 EXIF 的副本即可。

将 [游记模板](examples/first-trip.mdx) 中的示例文案、日期和照片编号换成自己的内容。封面自动出现在游记标题下。正文可用以下写法。

```mdx
import Photo from '../../components/Photo.astro'
import Pair from '../../components/Pair.astro'

<Photo id="kyushu/flight" size="panorama" alt="起飞中的飞机" caption="跑道上空" />

<Pair>
  <Photo id="kyushu/left" alt="左图说明" />
  <Photo id="kyushu/right" alt="右图说明" />
</Pair>
```

`Photo` 默认与正文同宽，`wide` 可以跨出正文栏，`panorama` 接近整屏宽度。`Pair` 按照片比例分配宽度，手机上自动改成上下排列。点照片可以放大、缩放和翻页。

### 先用 GitHub Pages 存图

新相册的 WebP 默认被 Git 忽略。希望随网站公开发布时，检查导出目录只包含计划公开的文件，再执行 `git add -f public/photographs/kyushu`。原图保留在 `originals/`。

### 接入 Cloudflare R2

1. 创建专用 R2 桶，绑定图片子域名，确认该域名能公开读取图片。创建仅对此桶有 Object Read & Write 权限的 R2 S3 凭据。
2. 运行 `cp .env.example .env.local`，在本机填入 `R2_ACCOUNT_ID`、`R2_BUCKET`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` 和 `R2_PUBLIC_URL`。最后一项形如 `https://img.lincolnzhou.us`，不带目录。`.env.local` 已被 Git 忽略。
3. 先运行 `npm run photos -- upload kyushu --dry-run`，核对数量和体积。再运行 `npm run photos -- upload kyushu`，这会上传相册清单内的全部 WebP。文件名带内容摘要，重复运行会跳过同名对象。
4. 工具逐张检查公开网址的响应，全部成功后才把相册清单切换到 R2。保留文章里的照片编号，提交更新后的 JSON 即可。构建会排除未引用的本地导出图。已在源码分支跟踪过的相册，可在确认切换后用 `git rm -r --cached public/photographs/kyushu` 停止跟踪，导出文件仍在本地。

## 发布

先检查修改范围，确认没有误收录的草稿或未公开照片。以下示例发布上面的游记，Git 需要有目标仓库的推送权限。

```sh
git add src/content/posts/kyushu.mdx src/content/albums/kyushu.json
git status --short
git commit -m "Publish Kyushu journal"
npm run deploy
```

[发布脚本](scripts/deploy.mjs) 要求当前分支为 `astro`、工作区干净。它会运行 `npm test` 和 `npm run build`，检查旧网址、日期、标题、代码块、插图、订阅条目和站内链接，然后推送源码，并用临时工作区将构建结果提交到 `master`。两个分支都使用普通推送。单独推送 `astro` 只会更新源码。

在 [Actions](https://github.com/Lincoln-Zhou/Lincoln-Zhou.github.io/actions) 查看 Pages 发布状态。需要撤销某次更新时，在 `astro` 分支用 `git revert` 撤销对应源码提交，再运行 `npm run deploy`。

## 旧站兼容

保留的 4 篇旧文沿用原路径、标题锚点、Atom ID 和 Disqus 讨论串地址。订阅链接和文章分享地址使用新域名。原有插图仍在 `/images/`。点击文章底部的评论按钮才会载入旧站的 Disqus。原 Universal Analytics 代码未启用。旧文封面摄影署名见[关于页](https://blog.lincolnzhou.us/about/)，字体及组件许可证见 [public/licenses](public/licenses)。
