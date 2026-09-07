# WebUI 组件系统决策

> 状态：已采纳，2026-09-05 修订第 2、6 条与禁止项
>
> 日期：2026-08-24（初版）、2026-09-05（修订）
>
> 范围：`packages/ui-core` 和 `apps/webui`
>
> 修订理由：[WebUI 重构计划](../design/webui-restructure-plan.md) 第 3.1 节。初版禁止使用 `createTheme` 与 `--mantine-*`，其直接后果是 Facet 必须自建平行 token 层 `tokens.css`；该层没有深浅色分支，因此浅色模式退化成 `styles.css` 中 191 条 `[data-appearance="light"]` 手工覆盖，接缝处仍然出现 21 处本决策禁止的 `.mantine-*` 覆盖。禁止主题化没有阻止耦合，只是让耦合未登记且更难维护。修订把"禁止配置主题"改成"只允许一个主题定义点"。

## 背景

WebUI 原先同时使用原生表单控件、仓库自有控件样式和领域视图样式。组件状态、键盘焦点和响应式 Modal 因此需要由项目自行维护。组件样式也容易与页面布局规则混在同一组 CSS 中。

本决策只规定组件选择和样式归属。它不修改 `lens-core` 合同、Facet 信息架构或业务交互。

## 决策

1. WebUI 和后续 GUI 的 React 组件层使用 Mantine 9。命令图标继续使用 Lucide。
2. `packages/ui-core/src/theme.tsx` 是**唯一**的主题定义点。它用 `createTheme` 声明 Facet 主题，并根据本地 `appearance` 偏好选择 `light` 或 `dark`。任何其他文件不得定义主题、不得声明第二套设计 token。
3. 代码可以使用 Mantine 的公开组件属性表达语义和尺寸，例如 `variant`、`color`、`size`、`leftSection` 和 `fullScreen`。这些属性不得通过自定义主题改变默认 token 或组件默认值。
4. 按钮、输入框、选择框、文本框、Modal、Tabs、Badge、Alert 和 Table 优先使用 Mantine 的有样式组件。
5. 树节点、整行选择项和遮罩等 Facet 自有结构可以使用 `UnstyledButton`。Facet CSS 负责这些结构的完整外观和布局。
6. Facet CSS 可以控制工作台外壳、领域视图、网格、滚动区域、宽度和响应式排列。Facet CSS 不得覆盖 Mantine 有样式组件的颜色、字体、边框、圆角、阴影或交互状态。
7. Facet CSS 需要颜色、间距、字体、圆角或阴影时，**必须最终解析到 Mantine 的 `--mantine-*` 变量**。Mantine 按 `[data-mantine-color-scheme]` 重新定义这些变量（见 `@mantine/core/styles.css`），因此深浅色由该层统一提供，Facet 不再需要按外观分支。

   允许一个语义别名层（`tokens.css`）为领域视图提供 `--color-rule`、`--space-sm` 这类可读名称，条件是：它是唯一的别名文件；每个别名的值只能是 `var(--mantine-*)` 或由此派生的 `calc()`/`color-mix()`；**不得出现字面颜色值**。别名层是命名，不是第二套调色板——初版 `tokens.css` 的问题正是它写死了与 Mantine 无关的字面值且没有深浅色分支。
8. Facet CSS 不得包含按外观分支的颜色覆盖。出现 `[data-appearance]` 之类的颜色分支即表示第 7 条被违反。

以下做法属于绕过主题，当前实现禁止使用：

- 在 `theme.tsx` 之外定义主题，或调用第二次 `createTheme`。
- 定义或重新赋值 `--mantine-*` 变量。声明主题请使用 `createTheme`；消费变量允许且是第 7 条要求的做法。
- 建立与 Mantine 平行的设计 token 集合（颜色、间距、字体、圆角、阴影）。
- 使用 `.mantine-*` 选择器修改组件。
- 使用全局 `button`、`input`、`select` 或 `textarea` 视觉规则修改 Mantine 控件。
- 通过传给有样式组件的 `className` 或 `classNames` 修改组件视觉 token。布局规则不受此项限制。

## 结果

- Mantine 决定主操作色、字体、圆角、间距和组件交互状态；`theme.tsx` 决定这些值。Facet 不复制这些 token，只消费。
- 深浅色仍是用户偏好。切换深浅色不构成主题覆盖。
- 绿色只用于产品标识、健康状态和领域状态。主操作使用 Mantine 默认主色。
- Facet 自有工作台可以保留领域布局和信息密度，但不得让这些规则泄漏到 Mantine 控件。
- Vite 把 Mantine 及其依赖构建为独立 chunk。该分包改善缓存边界，不减少总下载体积。

## 验收

提交前必须执行以下检查：

1. `pnpm run typecheck`
2. `pnpm run lint`
3. `pnpm test`
4. `pnpm run build`
5. 搜索 `createTheme`。结果只能出现在 `theme.tsx`。
6. 搜索 `--mantine-`。允许出现在 Facet CSS 的 `var()` 消费位置；不得出现在赋值位置。
7. 搜索 `.mantine-` 与 `[data-appearance`。结果必须为空。
8. 搜索原生 `button`、`input`、`select` 和 `textarea`。业务组件不得继续直接渲染这些控件。
9. 检查桌面和移动视口中的深色与浅色页面。页面不得出现越界、遮挡或空白渲染。

真实 Pair、Session、Run 和 Call 成功路径需要可用的 `lens-core` Provider。没有完成该验证时，当前实现文档必须标记为“待运行验证”。

## 相关文档

- [前端技术栈与架构基线](./frontend-tech-stack.md)
- [WebUI 当前实现合同](./webui-implementation.md)
- [UI 术语表](./ui-terminology.md)
