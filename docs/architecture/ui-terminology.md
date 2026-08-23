# UI 术语表

> 状态：当前术语
>
> 日期：2026-08-24
>
> 范围：`lens-facet` 的 React UI 和相关文档

| 术语 | 定义 |
|---|---|
| 组件库 | WebUI 和 GUI 共享的 React 控件依赖。当前组件库是 Mantine 9。 |
| Mantine 默认主题 | Mantine 9 自带的颜色、字体、间距、圆角、阴影和组件默认值。Facet 不创建自定义 Mantine 主题。 |
| 深浅色 | Mantine 默认主题的 `light` 或 `dark` 显示模式。用户可以选择固定模式或跟随系统。 |
| 有样式组件 | Mantine 负责外观和交互状态的组件，例如 `Button`、`TextInput`、`Modal` 和 `Tabs`。 |
| 无样式控件 | 只提供按钮语义和基础访问性、不提供业务外观的 `UnstyledButton`。Facet 用它构建树节点和整行选择项。 |
| Facet 布局 CSS | 控制工作台外壳、领域视图、网格、宽度、滚动和响应式排列的 CSS。它不得覆盖有样式组件的主题。 |
| 领域视图 | 展示 Lens 对象、状态和运行记录的界面，例如 Session 时间线、Task 树、Context 列表和 Call 记录。 |
| 主题覆盖 | Facet 改写 Mantine token、内部选择器、组件默认值或交互状态的行为。当前实现禁止主题覆盖。 |
| 组件属性 | Mantine 公开的实例级属性，例如 `variant`、`color`、`size` 和 `leftSection`。组件属性用于表达当前控件语义，不创建 Facet 主题。 |

代码标识符、HTTP Route、状态值和 `lens-core` 合同名称保持原样。文档不得用本术语表替换这些字面量。

组件边界见 [WebUI 组件系统决策](./ui-component-system-decision.md)。
