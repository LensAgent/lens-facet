# WebUI 组件库化与 Kimi 交互优化计划（设计材料，非当前规范）

> 状态：已实现并完成提交前核查
>
> 日期：2026-08-24
>
> 起始基线：`tuna` 分支，提交 `7032564`
>
> 实现提交：`b3ed1f1`、`41dca9d`、`984a4e9`、`4dc9b9d`、`cd4dad4`
>
> 当前规范：[WebUI 组件系统决策](../architecture/ui-component-system-decision.md)、[WebUI 当前实现合同](../architecture/webui-implementation.md)
>
> 文档规则：[文档生命周期](../DOCUMENT-LIFECYCLE.md)

## 目标

本工作分为两个阶段。第一阶段完成 WebUI 的 Mantine 组件库迁移。第二阶段使用 Kimi K3 审查并修复核心工作流中的交互问题。

第二阶段不得提前开始。只有第一阶段通过本文定义的验收门槛后，才能启动 Kimi K3。

## 角色

- Codex 是主 Agent。Codex 负责组件迁移、审查结论、范围控制、最终验证和 Git 操作。
- Kimi K3 是 Codex 监督下的前端审查与实现 Subagent。Kimi K3 负责发现交互问题、分析根因并实现经 Codex 批准的修复。
- Kimi K3 必须使用 `grill-with-docs` 和 `ste-writing`。`grill-with-docs` 所需的 `grilling` 和 `domain-modeling` 也必须可用。
- Kimi K3 遇到工具错误、合同冲突、证据不足或范围不明时，必须向 Codex 报告。Codex 负责补充上下文或停止该项修改。

## 第一阶段：完成组件库化

组件库化覆盖所有通用的可视控件和状态表达：

- 表单控件、按钮、Modal、Tabs、Table、Accordion、Badge、Alert、Loader 和 Tooltip 使用 Mantine。
- 空状态、加载状态、HTTP Method 和业务状态使用基于 Mantine 的共享表示。
- 真正需要边框的工具面板或重复记录可以使用 Mantine `Paper`。
- 页面分区、Project、树、Trace、列表和其他领域布局可以继续使用语义 HTML 和 Facet CSS。

迁移期间必须保留请求、轮询、状态机、导航、焦点语义和提交行为。不得在该阶段顺便优化交互。

`MantineProvider` 必须继续使用默认主题。代码不得传入 `theme`，不得调用 `createTheme`，不得定义 `--mantine-*` 变量，也不得使用 `.mantine-*` 或全局控件选择器覆盖 Mantine 的视觉 token。

### 第一阶段验收门槛

1. 业务源码不再直接渲染 `button`、`input`、`select`、`textarea`、`dialog`、`table`、`details` 或 `summary`。
2. 标准状态、提示、加载和空状态不再由自定义视觉类模拟。
3. `pnpm run typecheck`、`pnpm run lint`、`pnpm test` 和 `pnpm run build` 全部通过。
4. Pair、Project、Task、Session、Chat、Run/Call 和 Settings 的桌面与移动视口通过检查。
5. 深色和浅色模式不得出现遮挡、越界、空白渲染或不可辨认的状态。

## 第二阶段：Kimi K3 交互审查

Kimi K3 先以只读方式检查当前文档、组件库化后的代码、测试和运行中的前后端。审查范围包括：

- Pair。
- Project、Task 和 Session 导航。
- Chat、Run 和 Call。
- Session Tabs。
- 移动端核心路径。

控制中心不属于主动优化范围。只有控制中心的问题阻断核心路径时，才处理该问题。

每项发现必须包含严重级别、复现步骤、代码或运行证据、根因、最小修复方案和回归测试。Codex 必须复现并批准发现。Kimi K3 只能实现已批准的修复。

不得猜测或新增 `lens-core` Route。发现合同缺口时，只记录问题和影响。

## 验证与文档更新

- 每项交互修复必须增加对应的回归测试。
- 使用真实的未合并 `lens-core` 服务验证 Pair、资源选择、消息发送、流式输出、Call 审批和重连。
- 重点检查轮询是否导致 Pair 提示闪烁、组件重挂载、草稿丢失或焦点跳动。
- 通过静态检查、测试、构建、桌面和移动端浏览器检查后，记录实际结果。
- 已采纳的行为必须同步到 `docs/architecture/`。本文档不得替代当前规范。

## Kimi K3 审查结论

Kimi K3 完成只读审查后报告 10 项发现。Codex 对照 `lens-core@9bcbbfc9c33a36eaab05269c09304c001a201c09` 的事件合同复核，并批准 F1 至 F6。Kimi K3 实现第一版，Codex 完成合同修正、边界处理、测试和文档同步。

| 编号 | 严重级别 | 结论 | 处理 |
|---|---|---|---|
| F1 | 高 | `showRuntimeDetails=false` 同时关闭 `CORE-02`，导致 Chat 无法定位活动 Step 和显示流式输出 | 已修复。Chat 始终读取 Run detail 和 Step output；Call 审批继续放在 Calls/Trace |
| F2 | 高 | Chat 固定向前读取 100 条 Context Item，长对话看不到最新消息 | 已修复。改为向后分页，支持加载更早消息 |
| F3 | 高 | 仅按 `read_route` URL 前缀失效，无法更新 Run detail、Step output 和 Session Snapshot | 已修复。根据真实事件归属字段补充精确失效，并增加合同测试 |
| F4 | 高 | 新消息和流式输出不会保持底部可见 | 已修复。增加底部阈值和历史分页滚动锚点 |
| F5 | 中 | IME 组合期间按 Enter 可能误提交 | 已修复。支持 `isComposing` 和兼容性 `keyCode=229` 判断 |
| F6 | 中 | 斜杠菜单零匹配时阻止发送普通 `/...` 文本 | 已修复。零匹配时不拦截 Enter，也不禁用提交 |
| F7 | 中 | Task 或 Session 创建部分失败后的错误承接和 Session 补建路径不完整 | 已修复。保存 SES-02 稳定请求键与原始正文；Task 空状态可以精确重放，成功后才清除草稿 |
| F8 | 低 | Session tabpanel 的标签关联不完整 | 已修复。每个 tab 与 tabpanel 使用稳定且双向匹配的 ID、`aria-controls` 和 `aria-labelledby` |
| F9 | 低 | 切换 Session 标签会丢失未提交的 Call answer 和展开状态 | 已修复。按 `call_id` 保存 answer 草稿和展开状态；成功回答或终态后清除，最多保留 128 项 |
| F10 | 低 | 单次长连接中的 Stream buffer 条目不驱逐 | 已修复。单项上限 32,768 字符，最多保留 128 个未观察项；已观察项取消订阅后清除 |

Codex 在 390×844 真实浏览器回归中另发现一项移动端布局问题：旧的 `.session-overview header` 高特异性规则覆盖了移动端 Grid，长 Session 标题因此被压缩为单字符宽。实现已把该规则限定到 `.session-overview__header`，并为固定 Burger 预留空间。修复后长标题、状态 Badge、面包屑和操作区均正常显示。

Pair 轮询闪烁问题已在提交 `14263c4` 修复。Kimi K3 复核现有状态机和测试后，没有发现本轮组件迁移导致回退。

## 提交规则

提交前使用 `grill-with-docs` 分轮核对组件覆盖、交互修复、剩余风险和验证证据。用户确认后才能提交。

所有新提交都放在 `tuna` 分支。文档、组件库化和交互修复分别提交。不同交互问题继续按逻辑拆分。未经明确要求不得推送到 `origin/tuna`。

## 执行记录

| 阶段 | 状态 | 结果 |
|---|---|---|
| 计划登记 | 已完成 | 本文档已建立 |
| 组件库化 | 已完成 | 静态检查、测试、构建及桌面和移动端浏览器检查通过 |
| Kimi K3 审查 | 已完成 | 只读审查发现 F1 至 F10；Codex 批准 F1 至 F6 |
| 交互修复 | 已完成 | F1 至 F10 已实现并增加回归测试；移动端 Session header 回归已修复 |
| 自动验证 | 已完成 | typecheck、lint、39 项测试、合同同步检查、生产构建和静态扫描通过 |
| 真实浏览器 | 已完成 | 桌面和移动端深浅色基础页面通过；失败 Session、`CORE-02`、零匹配斜杠文本和移动端长标题通过 |
| 提交前核查 | 已完成 | 用户已确认组件边界、提交拆分、验证缺口、候选需求和测试数据状态 |
