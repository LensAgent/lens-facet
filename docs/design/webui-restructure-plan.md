# WebUI 重构计划（设计材料，非当前规范）

> 状态：待决策，未开始实现
>
> 日期：2026-09-05
>
> 起始基线：提交 `c25a0cb`
>
> 当前规范：[WebUI 当前实现合同](../architecture/webui-implementation.md)、[WebUI 组件系统决策](../architecture/ui-component-system-decision.md)、[UI 术语表](../architecture/ui-terminology.md)、[Project/Task/Session 层级需求](../architecture/session-hierarchy-requirements.md)
>
> 文档规则：[文档生命周期](../DOCUMENT-LIFECYCLE.md)
>
> 触发原因：视觉风格、导航与信息架构、密度与布局、交互流程、代码结构五个维度同时被判定为不满意。

## 1. 结论

1. **重建视图层**，而不是增量重构。保留数据层与已抽出的纯逻辑，重写 `packages/ui-core` 的 `.tsx` 与 CSS。理由见第 5 节：两条路线要改的是同一批代码，增量并不减少重写量。
2. **组件基座继续使用 Mantine 9，但必须允许真正的 `createTheme` 主题。** 当前主题不一致的直接原因是"禁止主题化"这条规则本身，见第 3.1 节。据此需要修订 [WebUI 组件系统决策](../architecture/ui-component-system-decision.md) 第 24-31 行的禁止项。
3. 重建同时修正第 4 节列出的合同偏差。这些偏差是客观的，与审美取向无关。

## 2. 现状测量（基线 `c25a0cb`）

| 部分 | 行数 | 重建后 |
|---|---|---|
| 数据层 `api-client` + `domain` + `contracts-types`（含各自测试） | 2872 | 原样保留 |
| `ui-core` 纯逻辑 `.ts`（无 JSX） | 714 | 原样保留 |
| `ui-core` 测试 | 70 | 原样保留 |
| `ui-core` 表现层 `.tsx` | 9065 | 重写 |
| `styles.css` + `tokens.css` | 6484 | 重写 |

静态门禁当前全部通过（`typecheck`、`lint`、22 项测试）。问题不在正确性。

`styles.css` 6420 行、1015 个规则块、215 个类根；32 条媒体查询使用 9 个互不相关的断点（`35 / 35.001 / 46 / 48 / 52 / 62 / 64 / 70 / 72rem`），与 Mantine 自身的断点体系无关。

## 3. 三个根因

### 3.1 三套主题机制，只有一套支持深浅色

| 层 | 负责 | 深浅色 |
|---|---|---|
| Mantine 9 默认主题 | 组件颜色、字体、圆角、间距、焦点 | 完整，`forceColorScheme` |
| `tokens.css`（64 行） | 外壳与领域视图颜色、字体、间距、圆角、阴影 | **无，单一固定调色板** |
| `styles.css`（6420 行） | 其余全部 | **191 条 `[data-appearance="light"]` 覆盖** |

`tokens.css` 在 `:root` 写死一套值：`--color-paper` 接近白色（`oklch(98.5%)`），`--color-sidebar` 接近黑色，没有任何 scheme 分支；而 `theme.tsx:23` 的 Mantine 默认是 dark。浅色模式因此只能由 `styles.css:3035` 起的 191 条覆盖手工维护。新增任何元素都要同时做对三件事：选对 token、记得补浅色覆盖、不与 Mantine 冲突。三次走偏的机会，而走偏正是"看起来不协调"的来源。

**关键因果链：** [组件系统决策](../architecture/ui-component-system-decision.md) 第 28 行禁止使用 `--mantine-*` 变量 → Facet 只能自建平行 token 层（`tokens.css`）→ 该层单模式 → 191 条浅色覆盖。而且接缝仍然需要打补丁：`styles.css` 里有 21 处被同一份决策禁止的 `.mantine-*` 覆盖（其中 11 处是 `.mantine-Button-root`，例如 `styles.css:512`、`:1864`、`:5602`），设定 `height`/`min-height`/`flex`。**这条规则没有阻止耦合，只是让耦合变得更差且未登记。**

Mantine 9.5.1 本身已经安装了需要的机制：185 个 `--mantine-*` 变量，并按 `[data-mantine-color-scheme]` 重新定义（`@mantine/core/styles.css:354` 为 dark，`:487` 为 light）。自定义 CSS 直接消费这些变量即可免费获得深浅色，`tokens.css` 与 191 条覆盖都不必存在。

### 3.2 没有路由

`AppView` 是 19 个取值的联合类型放在 `useState` 里（`App.tsx:66-69`、`:147`）。没有 URL，因此没有深链接、没有前进/后退、无法分享、刷新丢状态。更糟的是 `mainViewKey`（`App.tsx:308`）被用作主面板的 React `key`（`:411`），**每次导航都会卸载重建整个视图**，滚动位置、聊天位置和进行中的本地状态一并丢弃。

### 3.3 单一 762 行 God component

`App.tsx` 持有 11 个 `useState`，覆盖 project / workspace / task / session / agent / tab / view / search / modal。`SessionOverview` 接 12 个 prop。`activateProject` 与 `selectWorkspace` 近乎重复，后者存在的唯一原因是绕开一个 stale-closure 缺陷，见 `App.tsx:193-201` 自带的 9 行注释。

## 4. 合同偏差（客观，与审美无关）

| 偏差 | 代码 | 当前合同 |
|---|---|---|
| Workspace 成为第四层导航 | `TaskTree.tsx:380-390` 渲染 Project → Workspace → Task → Session | `session-hierarchy-requirements.md:20-23`、`webui-implementation.md:70`「Workspace 不成为第四层导航」。**由最近一次提交 `c25a0cb` 引入** |
| Session 不再是用户可见层级 | 侧栏只到 Task | `ui-terminology.md:23`、`session-hierarchy-requirements.md:14-16` 要求 Session 是真实的第三层；代码跟随的是已废弃的 `webui-chat-redesign-plan.md:440-444` |
| Session tab 为 7 个，含 `timeline` | `SessionSidePanel.tsx:17` | `webui-implementation.md:15` 规定 6 个：Chat / Trace / Context / Agents / Runs / Calls |
| 控制中心把 17 个页面压成一张平铺列表，入口在侧栏页脚按钮之后 | `App.tsx:74-110`、`:666-709` | `design.md:19-21` 要求 Runtime / 配置 / 诊断是有界的二级页面 |
| 仓库根 `AGENTS.md` 声称本仓库「只声明文档和历史资料的治理基线」 | 实际已有完整应用 | 已过时，需要更新 |
| `docs/design/webui-chat-redesign-plan.md` 未在 `docs/README.md` 登记 | — | `docs/README.md:3` 要求登记 |

## 5. 两条路线对比

| | 增量重构 | 重建视图层 |
|---|---|---|
| 数据层 | 不动 | 不动 |
| 纯逻辑 714 行 | 不动 | 不动 |
| `.tsx` 9065 行 | Phase 3 拆状态、Phase 4 重写 IA，实际覆盖全部 | 重写 |
| CSS 6484 行 | Phase 1 重做 token、Phase 5 重新切分，实际覆盖全部 | 重写 |
| 终点结构 | 保留当前组件树与类名体系 | 按新 IA 重新组织 |
| 主要风险 | 中途状态：新旧 token 与新旧 IA 并存 | 隐式行为丢失，见第 6 节 |

**两条路线要改的是同一批 15,549 行。** 增量重构不减少重写量，只是把顺序变难（先修 token，再改 IA，再重新切分刚切分过的 CSS），并且终点仍然带着五个维度都被判定为不满意的结构。因此推荐重建。

## 6. 重建的风险与缓解

必须保留的行为，以及它们现在在哪：

| 行为 | 位置 | 是否已可移植 |
|---|---|---|
| 滚动锚定：仅在贴近底部时跟随，上翻后不强制回到底部 | `chat-scroll.ts`(15) + `webui-implementation.md:64` | 是 |
| 草稿保留 | `draft-store.ts`(32) | 是 |
| Slash 菜单与 IME 合成期不提交 | `slash-command.ts`(182) + `webui-implementation.md:66` | 是 |
| 本地偏好（appearance、活动 Project/Workspace、工具加载模式） | `local-preferences.ts`(111) | 是 |
| Direct Call 控制台 | `direct-call.ts`(113) | 是 |
| 查询键与分页约定 | `project-list` / `session-list` / `task-list` / `session-agents` / `chat-history`(208) | 是 |
| PairGate 状态，且批准前不得显示健康态 | `App.tsx:720-731` + `webui-implementation.md:43` | 否，需重新推导 |
| 连接阶段 banner 与重连 | `App.tsx:715-744` | 否，需重新推导 |
| 分页游标冲突丢弃 `webui-implementation.md:54`、网络错误不自动重试 `:52` | 分散在各查询 | 否，需逐项核对 |
| 分页加载旧消息时保留阅读位置 | `ChatView.tsx` | 否，需重新推导 |

**风险最高的 6 项已经在 714 行可移植逻辑里，这是重建可行的主要原因。** 剩余 4 项集中在连接与分页语义，数量有限且都有文档条目可核对。

## 7. 组件基座建议

| 方案 | 评价 |
|---|---|
| 保持 Mantine 默认主题不变 | **否。** 与"不满意视觉风格"直接冲突：默认主题本身就是当前的视觉风格，而当前决策禁止改它 |
| Mantine + 真正的 `createTheme` | **推荐。** 根因是禁止主题化；185 个随 scheme 翻转的变量已经装好；密度可以通过 theme 的 `spacing`/`fontSizes`/`radius`/`defaultProps` 全局设定，不必逐个组件打补丁 |
| Headless 基座（Radix / Base UI 等）+ 自建样式 | **不推荐。** 本仓库已证明的失败模式正是无管理的自建样式表（6420 行、215 个类根、191 条覆盖）。再交出更多自建样式是错误的处方 |

采纳"Mantine + createTheme"需要修订 [组件系统决策](../architecture/ui-component-system-decision.md)：解除第 26-28 行对 `createTheme`、`theme=` 和 `--mantine-*` 的禁止，改为"单一主题定义点"约束；保留第 29-31 行对 `.mantine-*` 选择器和全局控件选择器的禁止（那仍然是绕过主题的补丁行为）。

## 8. 阶段计划（重建路线）

每个阶段独立可验证，且不产出下一阶段会删除的成果。

**Phase A — 决策与契约修订。** 确定视觉方向与密度基准；修订组件系统决策；把第 4 节的合同偏差逐条确认为"改代码"还是"改合同"。产出物是文档，不含代码。

**Phase B — 骨架。** 路由（URL 承载 project / task / session / tab 选择）、选择状态进 zustand、单一主题定义点（`createTheme` + 直接消费 `--mantine-*`）。验收：深链接可用、前进后退可用、导航不再卸载主面板、`tokens.css` 与 191 条覆盖全部删除。

**Phase C — 主工作流。** 三级 rail（Project → Task → Session，Workspace 降为 Project 头部的选择器）、Session 工作台与 6 个 tab。验收：第 6 节前 6 项行为通过；`webui-implementation.md:15` 的 tab 集合一致。

**Phase D — 次级面。** Runtime / Settings / Diagnostics 拆成真实目的地，替换页脚按钮后的嵌套平铺列表。

**Phase E — 收尾。** 删除旧 `.tsx` 与旧 CSS；核对第 6 节后 4 项行为；Mantine 断点收敛为 3 个。

## 9. 待运行验证

以下结论只能在真实 `lens-core` 上确认，本计划不得假定其已通过：PairGate 批准流、SSE `stream.delta` 到 `CORE-04` 的回读、Provider 成功路径、长时间重连、分页游标冲突。承接 `webui-implementation.md:95-97` 与 `session-hierarchy-requirements.md:69-74` 的既有待验证项。
