# ForkMind

ForkMind 是一个本地优先的分支式 AI 思维画布。它把线性聊天拆成可以继续追问、并行比较、互相引用的节点网络，适合做方案探索、写作推演、需求拆解和多路线对比。

项目使用 SvelteKit + Svelte 5 构建，部署目标是 GitHub Pages。运行时不依赖后端服务，项目数据和 API key 都保存在浏览器本地。

## 功能

- 分支式节点画布：用户节点、AI 回复节点、系统提示词节点可以通过连接形成上下文路径。
- 固定 Start 节点：画布始终保留一个不可删除的 System Instruction 节点，用来放全局提示词。
- 本地持久化：项目内容自动保存到 `localStorage`，也可以导入/导出项目 JSON。
- OpenAI-compatible 支持：可配置 Base URL、API key、model、temperature 和 max tokens。
- 流式回复：AI 回复会随着流式文本实时更新节点内容和尺寸。
- Markdown 预览：支持 Markdown、KaTeX 公式和 Mermaid 图，也可以切换 Raw 查看原文。
- 节点操作：支持复制节点文字、删除节点、挂载文本附件、固定/排除上下文、引用其他节点。

## AI 配置

右上角选择 `OpenAI` 后，可以展开模型设置：

- `Base URL` 默认为 `https://api.openai.com/v1`
- `API key` 只保存在浏览器 localStorage，不会写入项目导出文件或仓库
- `Model` 可以手填，也可以点击搜索按钮读取 provider 的模型列表

因为 GitHub Pages 是纯静态托管，OpenAI-compatible 请求会由浏览器直接发出。所使用的 provider 需要允许浏览器跨域请求；如果 provider 不支持 CORS，可以改用支持 CORS 的兼容服务，或在本地/其他平台加一层代理。

## 本地开发

```sh
npm install
npm run dev
```

默认开发地址：

```text
http://localhost:5173/
```

常用检查：

```sh
npm run check
npm run build
```

## GitHub Pages 部署

项目已经配置 `.github/workflows/pages.yml`。推送到 `main` 后会自动：

1. 安装依赖
2. 使用 SvelteKit static adapter 构建 `build/`
3. 上传 Pages artifact
4. 部署到 GitHub Pages

workflow 会自动把 `BASE_PATH` 设置为仓库名，例如当前仓库会构建到 `/ForkMind` 子路径下。`static/.nojekyll` 用来避免 GitHub Pages 处理 `_app` 静态资源目录。

部署后地址通常是：

```text
https://minsecrus.github.io/ForkMind/
```

如果首次部署后页面还没出现，在 GitHub 仓库的 `Settings -> Pages` 里确认 source 选择的是 `GitHub Actions`。

## 项目结构

```text
src/lib/components/forkmind/  画布和节点 UI
src/lib/forkmind/             项目模型、图计算、OpenAI-compatible 客户端
src/routes/                   SvelteKit 页面入口
static/                       静态资源和 Pages 配置
```

## 说明

ForkMind 当前是单人本地项目工具，不会把项目数据同步到服务器。清理浏览器数据会清掉本地保存的画布，重要内容请及时导出 JSON。
