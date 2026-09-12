# lens-facet WebUI 当前实现合同

> 状态：已实现
> 日期：2026-08-24
> `lens-core` 合同基线：`89899a63083700f84f5b6e3fba2dc1a496f09bc8`
> 治理说明：本文描述当前 Harness-first 实现。HTTP Route、Schema、错误、SSE 和页面验收以 [frontend-api-requirements.md](./frontend-api-requirements.md) 为准。后端缺口和后续协作需求以 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md) 为准。

## 1. 实现范围

| 范围 | 当前实现 |
|---|---|
| Project | pnpm workspace、TypeScript/ESM、Node `>=24.0.0` |
| WebUI | React 19、Vite、Mantine 9、Lucide、TanStack Query、Zustand |
| 信息架构 | Harness-first；首屏是 New Task/Session 对话，左侧只显示 Project -> Task -> Session，控制中心为二级入口 |
| Session 工作台 | Chat、Trace、Context、Agents、Runs、Calls 标签页；Chat 显示对话、流式输出、Run 状态、错误和 Composer；工具 Call、审批和用户输入位于 Calls/Trace |
| Project/Workspace | Project 拥有 Task 和 Workspace；Active Workspace 驱动新 Session、Direct Call 与文件操作；既有 Agent 显示自身持久化绑定 |
| Session 归属 | Agent/Subagent 只在 Session 的 `Agents` 标签页管理；Files 保持 Project 入口并进入所选 Agent 的 Workspace |
| 合同类型 | `packages/contracts-types` 保存来源 commit、107 个错误码、115 条已注册 Route 和关键 wire 类型 |
| HTTP/SSE | `packages/api-client` 是唯一 `fetch` 所有者 |
| 状态 | `packages/domain` 保存连接、同步、事件、请求日志和流式 ring buffer |
| UI | `packages/ui-core` 保存 Mantine Provider、Dashboard、领域操作页、会话工作台、设置和诊断组件 |

主要入口是 `packages/ui-core/src/App.tsx`。默认入口是 `SessionComposer`；已选 Session 由 `ChatView.tsx` 和 `SessionSidePanel.tsx` 的标签页组件组成 Harness 工作台。Agent/Subagent 运行时管理位于 Session 的 `Agents` 标签；Runtime Role 默认值和模型配置位于 Settings → Agents。Settings 使用 General、Agents、Capabilities、Diagnostics 四个可折叠顶层分组；Capabilities 下包含 Policy、Tools、MCP 和 LSP，Logs 位于 Diagnostics 下。

Tools 页面按 `kind=tool` 读取 Capability Catalog，并为每个工具提供 `eager`/`deferred` 选择。当前选择保存为浏览器本地偏好；它不会伪装成后端运行时配置，直到 `lens-core` 提供对应的配置覆盖合同。MCP 与 LSP 页面继续通过现有 `CFG-01`/`CFG-03` 配置文件 CAS 流程管理服务器。

Policy 页面选择一个 `policyPresets` 预设，按普通 Capability 行编辑 `read_only`、`project_write`、`external`、`ask` 或 `auto_approve`。空选择会删除该 Capability 的映射，因此不会把它提供给 LLM。`kind=command` 的 Capability 不进入普通策略表；它们在独立的 `slash_command_list` 区域提供 schema/描述，再由 `slash_command_run` 调用。

New Task 页面显式选择 Project 和 Workspace，通过 `CORE-15` 读取同一组命名 Policy preset，并把 Workspace ID 与 preset 名称分别提交到 `SES-02.workspace_id` 和 `SES-02.policy_preset`。`read_only`、`project_write`、`external`、`ask` 和 `auto_approve` 是 preset 内的 Capability Policy value，不是可直接提交的 preset 名称。

## 2. Route 覆盖

当前目标 Catalog 登记 115 条已在 `lens-core` 注册的显式 Route 和 1 条需求型 `MAINT-01`，共 116 条唯一 `method + path`。Fastify 派生 HEAD 不是业务能力。

- 已注册 Route 的领域入口分布在 Harness 主路径、`Operations*.tsx`、Settings 页面、Project Direct Call 工作台、同步控制器和 API client。
- APIs 页的 Reference 显示每条 Route 的 availability；按领域的 Route Console 可执行剩余低频或调试调用。
- `MAINT-01` 在 Runtime 页显式标记为 required Route，要求 `{confirm:true}`，并在后端采用前允许返回 `ROUTE_NOT_FOUND`。它不自动重试。

## 3. 传输与身份边界

- `apps/`、`packages/domain` 和 `packages/ui-core` 禁止直接调用 `fetch`。
- 浏览器使用 `X-Lens-Client-Kind: browser` 和由稳定浏览器运行时特征确定性计算的 fingerprint；不使用随机 UUID 或 localStorage 生成 identity。Fingerprint 和 identity 都不是 secret。
- PairGate 显示稳定的等待状态和人工编辑 `config/pair.json` 的提示，不读取 Pair 文件。有限退避探测在后台执行，确认批准前不得切换成健康检查状态。
- Config 请求日志遮罩内容；身份 Header 不进入请求日志。
- Artifact 只能通过 ART-01 GET 下载；可选单 Range 由客户端显式输入。
- Direct Call 的结构化 Result 超过 inline 限制时，客户端按 `artifact_ids` 顺序读取 CORE-32 metadata，并通过 ART-01 补取首个 `application/json` Artifact；无法取得结构化内容时显示读取错误，不能把外置或截断结果显示为空集合。
- Project-scoped 请求使用 `X-Lens-Project-Id`；SSE 同时使用 `project_id` query。切换 Project 会取消并删除旧作用域 Query，清空旧 Snapshot/revision，并重新握手。每次同步循环保存 generation；旧 Project 的异步回调只有 generation 仍匹配时才能写入连接状态、Snapshot、revision 或 SSE buffer。

## 4. 幂等、revision 与分页

- `AG-02`、`CALL-02`、`CORE-10`、`CORE-11` 和 `CORE-12` 使用服务端要求的 Idempotency-Key。
- pending mutation 禁止重复提交；网络错误不自动重试。
- Task archive/restore/purge、Run cancel/retry、Call 决策、Context projection、Override 和 Capability load/unload 都使用后端返回的 revision CAS。
- cursor 保持不透明；分页冲突时丢弃 cursor 并读取第一页。
- Chat 使用 `CTX-01 direction=backward` 读取最新 100 条 Context Item。用户可以继续加载更早页面；页面在 UI 中按时间正序合并。
- Chat 使用 `CORE-06` 批量恢复 Message 正文。Message ID 先去重，再按每批最多 1000 条读取。

## 5. SSE 与同步

同步顺序固定为 health live、health ready、SSE 订阅、Snapshot。SSE 不 replay；sequence gap、epoch 变化、digest 变化、`snapshot_required` 或断开都会重新握手。`entity.changed` 通过 `read_route` 失效 Query，并根据归属字段补充 Session Snapshot、Run detail/timeline 和 Step output 的精确失效。`stream.delta` 写入按 step/attempt 分区的有界 buffer，最终事实必须回读 Message 或 CORE-04。Project 切换会递增 generation；上一代仍在途的 health、ready、SSE、Snapshot 或 retry 完成后不得覆盖新 Project 状态。

Dashboard、Calls、History、Runtime 和 Context 页消费同一 Project 作用域的连接状态与 Query 缓存，不为同一实体建立第二事实源。Query key 使用 `client_id + project_id` 作用域。

Chat 始终读取活动或最近 Run 的 `CORE-02`。活动 Step 存在时读取 `CORE-04`，并叠加同一 step/attempt 的临时 SSE buffer。活动 Run 在 Step 快照到来前显示 `Thinking…`。用户位于底部附近时，新消息和流式输出保持底部可见；用户上翻后，页面不强制跳回底部。加载更早消息时，页面保持原有阅读位置。

Composer 在 IME 组合期间不处理提交快捷键。斜杠菜单存在可选项时拦截 Enter；没有匹配项时允许用户把以 `/` 开头的文本作为普通消息发送。

## 6. 视觉系统

根目录 [design.md](../../design.md) 锁定现代极简运维风格与 Harness-first 工作台。左侧只显示 Project -> Task -> Session，并在 Project 下方显示 Active Workspace 控件；Workspace 不成为第四层导航。对话和高频 Run/Call 状态优先。Session runtime、Context、Agents/Subagents、Runs 和 Calls 位于 Session 顶部标签页。Project Files 从 Project 入口打开并明确当前 Workspace；多根 Workspace 还必须显式选择当前 Workspace folder，文件浏览和读取使用该根下的绝对路径。密集事实网格、有界表格和 JSON inspector 留在控制中心。绿色只用于产品标识和健康状态。主操作沿用 Mantine 默认主题。深色为默认模式，用户可以显式选择浅色。动画只用于小范围反馈，并遵守 reduced motion。移动宽度必须使用单列布局，元素不得重叠。

Mantine 9 是 WebUI/GUI React 组件基线。`packages/ui-core/src/theme.tsx` 是唯一的主题定义点：它用 `createTheme` 声明颜色、间距、字体、圆角、阴影与组件 `defaultProps`（密度基准比 Mantine 默认更紧），并根据用户偏好选择深浅色。`tokens.css` 是语义别名层，每个别名解析到 `var(--mantine-*)`，不含字面颜色值；深浅色因此完全由 Mantine 提供，Facet CSS 不再有按外观分支的颜色规则。`packages/ui-core/src/theme-boundary.test.ts` 以可执行方式约束这些边界。正常工作流只展示对象、状态、错误和动作。Prompt、Schema 与实现说明只进入文档或诊断页。移动端 Session header 使用单列 Grid，并为固定 Burger 预留空间；长标题可以换行，状态 Badge 不参与收缩。组件属性和 Facet CSS 的边界见 [WebUI 组件系统决策](./ui-component-system-decision.md)。统一术语见 [UI 术语表](./ui-terminology.md)。

## 7. 运行

开发端口为 `4173`；Vite 将 `/health` 和 `/api` 代理到未设置时的 `http://127.0.0.1:4317`：

```powershell
pnpm run dev
```

生产部署必须为 `/health` 和 `/api` 提供同源 reverse proxy。

## 8. 验证状态

2026-08-24 已通过：

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test`
- `pnpm run build`
- Playwright Chromium：桌面 `1440x900`、移动 `390x844`，深色/浅色的 New Task、Settings、Project 和 Session 失败路径；无可见元素越界或页面异常
- 真实 Session Chat：发出 `CORE-02`，不发无用的 `CORE-09`；零匹配 `/...` 文本保持可发送

本轮 Harness-first 实现已通过上述门禁；真实服务已启动并验证 health、Task/Agent/Message 创建、失败 Run、Run timeline、Context 读取和 Session Chat。默认 OpenAI Provider 缺少 API key 时，`lens-core` 在异步执行路径抛出 `MODEL_STREAM_FAILED` 并退出；重启后的 Recovery 保留失败 Run。该环境没有活动 Step，因此 `CORE-04`、成功 Assistant 回复和工具审批流仍待可用 Provider 的浏览器验证。

真实 `lens-core@89899a63083700f84f5b6e3fba2dc1a496f09bc8` 的 HTTP/SSE、Pair、Config CAS、Provider 调用、Artifact Range、长时间重连和高频流式负载仍待完整运行验证。本轮静态门禁覆盖新增客户端合同；Session/Run/Call 成功路径、Artifact metadata、OpenAPI、metrics 和 traces 仍待真实服务验证。`MAINT-01` 后端采用、请求确认、并发跳过、审计日志和无敏感路径响应也待运行验证。
