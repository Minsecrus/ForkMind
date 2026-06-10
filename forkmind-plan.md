# ForkMind 产品与技术计划

## 1. 产品定位

ForkMind 是一个本地优先的 AI 思维画布工具。它把线性聊天变成可自由展开的节点网络，让用户可以在不同思路之间分支、引用、回看和组合上下文。

第一版不做“又一个聊天软件”，而是验证一个核心命题：

> 在画布上分支思考，比在线性聊天里不断滚动更清楚。

目标用户要覆盖普通用户，而不只面向程序员。因此界面术语要尽量自然，核心操作用“新分支”“引用”“固定到上下文”“排除上下文”“挂载文件”等表达，不要求用户理解图数据库、上下文继承、RAG 等概念。

## 2. 第一阶段目标

第一阶段先做 Web MVP，不急着做 Wails 桌面端。前端核心应该可被未来桌面壳承载，但早期重点是验证画布交互和分支上下文模型。

建议技术路线：

- Svelte / SvelteKit
- TypeScript
- 本地状态与 JSON 导入导出
- Mock AI，暂不接真实模型
- 画布优先，不做右侧详情面板
- 后续再考虑 Wails 包装为桌面端

第一版完成后，ForkMind 应该能让用户完成：

- 在画布上创建用户问题节点
- 生成 mock AI 回复节点
- 从任意节点继续展开新分支
- 自由拖动节点
- 缩放、拖动画布、查看小地图
- 多选、路径选择、框选
- 给节点挂载文件，并让附件内容进入上下文
- 引用其他节点作为额外上下文
- 固定或排除某些上下文
- 保存为项目文件夹，文件夹内只包含一个 JSON 数据文件

## 3. 核心概念

### 3.1 节点

节点是 ForkMind 的基本单位。用户问题和 AI 回复是两个不同节点，通过边连接。

建议节点结构：

```ts
type NodeRole = "user" | "assistant" | "system";

type ForkMindNode = {
  id: string;
  role: NodeRole;
  title: string;
  content: string;
  position: {
    x: number;
    y: number;
  };
  size?: {
    width: number;
    height: number;
  };
  attachments: Attachment[];
  references: NodeReference[];
  contextOptions: {
    pinned?: boolean;
    excluded?: boolean;
    includeAttachments?: boolean;
  };
  createdAt: string;
  updatedAt: string;
};
```

节点在画布上直接展示主要内容，不设置右侧详情面板。长内容可以在节点内折叠或展开，后续再根据体验决定是否增加聚焦编辑模式。

### 3.2 边

边表示节点之间的语义关系。第一版只保留三种边：

```ts
type EdgeType =
  | "continue"  // 从一个上下文继续提出用户问题
  | "reply"     // assistant 对 user 的回复
  | "reference"; // 手动引用其他节点作为上下文
```

语义规则：

- `continue`：从 `assistant` 或根节点继续产生新的 `user` 节点。
- `reply`：从 `user` 节点生成对应的 `assistant` 回复节点。
- `reference`：任意节点引用任意其他节点，作为额外上下文。

重要约定：

- 分支不需要单独的 `fork` 类型。
- 一个 `assistant` 节点下面可以有多个 `continue -> user` 子节点，这就是多个分支。
- 从 `user` 节点点击“新分支”时，系统不创建 `user -> user`，而是找到该 `user` 的上游上下文，在同一个父级下创建新的兄弟 `user` 节点。

示例：

```txt
Assistant A
 ├─ User B: 怎么实现？
 │   └─ Assistant C
 └─ User D: 有什么风险？
     └─ Assistant E
```

这里 `User B` 和 `User D` 共享 `Assistant A` 之前的上下文，但彼此不会污染。

## 4. 上下文规则

当用户从某个节点发起 mock AI 回复时，系统需要组装上下文。

基础规则：

```txt
当前用户节点
+ 沿 continue / reply 向上追溯到根节点
+ 当前路径中未被排除的节点
+ 手动 reference 的节点
+ pinned 节点
+ 上述节点中允许进入上下文的附件文本
```

排除规则：

- 被 `excluded` 标记的节点不进入上下文。
- 如果一个节点被排除，它的附件默认也不进入上下文。
- 引用节点默认进入上下文，后续可以扩展为“只引用摘要”“引用但不带附件”等模式。

固定规则：

- `pinned` 节点作为全局背景进入上下文。
- 固定节点需要在 UI 上有明显标记。
- 普通用户 UI 文案建议使用“固定到上下文”，不要直接写 `pin`。

引用规则：

建议引用不要只存裸 ID，而是保存对象，方便未来扩展：

```ts
type NodeReference = {
  nodeId: string;
  mode: "context";
  includeAttachments?: boolean;
};
```

MVP 只实现 `mode: "context"`。

## 5. 附件设计

附件不是普通文件收藏，而是“可以进入 AI 上下文的材料”。

第一版建议支持：

- `.txt`
- `.md`
- `.json`
- `.csv`
- 其他可读取为文本的文件

暂缓支持：

- PDF 正文解析
- Word 文档解析
- 图片 OCR
- 大型二进制文件内嵌
- 向量检索 / RAG

建议附件结构：

```ts
type Attachment = {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: "text" | "unsupported";
  extractedText?: string;
  createdAt: string;
};
```

因为项目文件夹内只保存一个 JSON 数据文件，MVP 先保存附件的文本提取结果和文件元数据，不把原始二进制完整塞进 JSON。这样可以满足“附件能进入上下文”，同时避免项目文件过大。

Mock AI 回复里应该显示它看见了哪些附件，例如：

```txt
已读取上下文附件：需求草稿.md、竞品列表.csv
```

这样即使暂时没有真实模型，也能验证附件上下文体验是否成立。

## 6. 画布交互

画布是 ForkMind 的第一界面，不是聊天记录的附属视图。

第一版需要支持：

- 节点自由拖动
- 画布拖动
- 缩放
- 小地图
- 节点多选
- 框选
- Shift 路径选择
- 从节点右侧展开新分支

选择规则：

```txt
点击节点：选中该节点
Ctrl + 点击：多选 / 反选单个节点
Shift + 点击：选中上一次选中节点到当前节点之间的路径
普通框选：替换当前选择
Shift + 框选：追加框选区域
```

不做：

```txt
Ctrl + A 全选
```

布局规则：

- 新分支默认创建在当前上下文节点右侧。
- 多个分支纵向错开，避免重叠。
- 节点允许用户后续自由拖动。
- 自动布局只负责初始位置，不强行覆盖用户手动摆放。

节点展示建议：

- `user` 和 `assistant` 节点视觉上明显区分。
- 节点上展示角色、首句/标题、主要内容、附件数量、上下文状态。
- 固定、排除、引用、附件应该以图标或小标记表现。
- 不在画布外放右侧详情面板。

## 7. Mock AI

第一版先使用 mock AI，但 mock 不能太假。它应该模拟真实调用的关键状态。

需要支持：

- 生成中状态
- 流式输出效果
- 重试
- 失败状态
- 显示本次使用了哪些上下文节点
- 显示本次读取了哪些附件

Mock 回复可以基于当前上下文生成可读的占位文本，例如：

```txt
这是基于当前分支路径生成的模拟回复。
本次上下文包含 5 个节点、2 个附件、1 个引用节点。
```

这样可以在不接真实 API 的情况下验证核心产品体验。

## 8. 本地项目格式

ForkMind 项目最终表现为一个项目文件夹，但文件夹内部只保存一个 JSON 数据文件，例如：

```txt
my-project.forkmind/
  project.json
```

建议顶层结构：

```ts
type ForkMindProject = {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  viewport: {
    x: number;
    y: number;
    zoom: number;
  };
  nodes: ForkMindNode[];
  edges: ForkMindEdge[];
  settings: {
    language: "zh-CN" | "en-US";
    mockAI: boolean;
  };
};
```

边结构：

```ts
type ForkMindEdge = {
  id: string;
  type: EdgeType;
  sourceNodeId: string;
  targetNodeId: string;
  createdAt: string;
};
```

保存策略：

- 浏览器内自动保存草稿。
- 用户可以导出 `.forkmind/` 项目文件夹。
- 用户可以导入 `.forkmind/` 项目文件夹继续编辑。
- MVP 阶段如果受浏览器文件夹读写能力限制，可以临时提供单个 `project.json` 的导入导出，但数据结构按项目文件夹设计。
- 第一版不做云同步和账号系统。

## 9. MVP 范围

第一版必须做：

- 画布基础交互
- 节点创建、编辑、删除
- `user` / `assistant` role
- `continue` / `reply` / `reference` 边
- 从节点创建新分支
- Mock AI 回复
- 上下文路径组装
- 引用节点
- 固定 / 排除上下文
- 文本附件挂载并进入上下文
- JSON 导入导出
- 小地图
- 缩放与拖动画布
- Ctrl 多选、Shift 路径选择、框选

第一版暂不做：

- 真实模型 API
- Wails 桌面打包
- 云同步
- 登录注册
- 多人协作
- PDF / Word / OCR 解析
- 向量数据库
- 插件系统
- 模板市场
- 移动端适配

## 10. 后续阶段

### 阶段 2：真实模型

- BYOK
- OpenAI / DeepSeek 接入
- Ollama 本地模型接入
- Streaming 输出
- 错误处理与重试
- token 估算与上下文裁剪

### 阶段 3：更强上下文

- 引用节点时选择是否带附件
- 节点摘要
- 超长上下文压缩
- 文件解析扩展
- 分支对比
- 搜索节点和附件内容

### 阶段 4：桌面端

当 Web MVP 证明体验成立后，再考虑 Wails。

桌面端价值：

- 更自然的本地文件读写
- 更方便连接 Ollama
- API Key 留在本机
- 离线项目管理
- 后续支持全局快捷键、托盘、剪贴板增强

桌面端不应该是第一阶段重点。第一阶段要把“画布分支思考”做对。

## 11. 仍待命名的问题

中文项目名暂时不急。内部可以继续叫 ForkMind。

UI 动作建议先使用：

- 新分支
- 继续追问
- 引用
- 固定到上下文
- 排除上下文
- 挂载文件
- 导入项目
- 导出项目

中文名后续可以围绕这些方向发散：

- 分岔思维
- 思路树
- 分支脑图
- 岔路思考
- 思维分叉

目前不建议为了中文名耽误产品模型。
