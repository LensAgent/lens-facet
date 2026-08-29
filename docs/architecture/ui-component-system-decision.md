# WebUI 组件系统决策

> 状态：已采纳
>
> 日期：2026-08-24
>
> 范围：`packages/ui-core` 和 `apps/webui`

## 背景

WebUI 原先同时使用原生表单控件、仓库自有控件样式和领域视图样式。组件状态、键盘焦点和响应式 Modal 因此需要由项目自行维护。组件样式也容易与页面布局规则混在同一组 CSS 中。

本决策只规定组件选择和样式归属。它不修改 `lens-core` 合同、Facet 信息架构或业务交互。

## 决策

1. WebUI 和后续 GUI 的 React 组件层使用 Mantine 9。命令图标继续使用 Lucide。
2. `packages/ui-core/src/theme.tsx` 使用 Mantine 默认主题。该文件只根据本地 `appearance` 偏好选择 `light` 或 `dark`。
3. 代码可以使用 Mantine 的公开组件属性表达语义和尺寸，例如 `variant`、`color`、`size`、`leftSection` 和 `fullScreen`。这些属性不得通过自定义主题改变默认 token 或组件默认值。
4. 按钮、输入框、选择框、文本框、Modal、Tabs、Badge、Alert 和 Table 优先使用 Mantine 的有样式组件。
5. 树节点、整行选择项和遮罩等 Facet 自有结构可以使用 `UnstyledButton`。Facet CSS 负责这些结构的完整外观和布局。
6. Facet CSS 可以控制工作台外壳、领域视图、网格、滚动区域、宽度和响应式排列。Facet CSS 不得覆盖 Mantine 有样式组件的颜色、字体、边框、圆角、阴影或交互状态。
7. `styles.css` 只作为有序入口。领域样式位于 `styles/` 子目录；文件顺序必须保持既有 cascade。业务 CSS 不得引用 `.mantine-*` 私有类名。

以下做法属于主题覆盖，当前实现禁止使用：

- 向 `MantineProvider` 传入 `theme`。
- 调用 `createTheme` 定义 Facet 主题。
- 定义或修改 `--mantine-*` 变量。
- 使用 `.mantine-*` 选择器修改组件。
- 使用全局 `button`、`input`、`select` 或 `textarea` 视觉规则修改 Mantine 控件。
- 通过传给有样式组件的 `className` 或 `classNames` 修改组件视觉 token。布局规则不受此项限制。

## 结果

- Mantine 决定主操作色、字体、圆角、间距和组件交互状态。Facet 不复制这些 token。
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
5. 搜索 `createTheme`、`theme=`、`--mantine-` 和 `.mantine-`。结果不得包含 Facet 主题覆盖。
6. 搜索原生 `button`、`input`、`select` 和 `textarea`。业务组件不得继续直接渲染这些控件。
7. 检查桌面和移动视口中的深色与浅色页面。页面不得出现越界、遮挡或空白渲染。

真实 Pair、Session、Run 和 Call 成功路径需要可用的 `lens-core` Provider。没有完成该验证时，当前实现文档必须标记为“待运行验证”。

## 相关文档

- [前端技术栈与架构基线](./frontend-tech-stack.md)
- [WebUI 当前实现合同](./webui-implementation.md)
- [UI 术语表](./ui-terminology.md)
