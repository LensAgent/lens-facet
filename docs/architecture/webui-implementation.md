# lens-facet WebUI 当前实现合同

> 状态：已实现
> 日期：2026-08-30
> `lens-core` 合同基线：`u/tuna@3481f8eb6e866baaa5991f3b4d8f76723497c63e`
> 治理说明：本文描述当前 Harness-first 实现。HTTP Route、Schema、错误、SSE 和页面验收以 [frontend-api-requirements.md](./frontend-api-requirements.md) 为准。后端缺口和后续协作需求以 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md) 为准。

## 1. 实现范围

| 范围 | 当前实现 |
|---|---|
| Project | pnpm workspace、TypeScript/ESM、Node `>=24.0.0` |
| WebUI | React 19、Vite、Mantine 9、Lucide、TanStack Query、Zustand |
| 信息架构 | Harness-first；首屏是 New Task 对话，左侧固定为 Project、Workspace 和 Task -> Session；Settings 与 Diagnostics 是独立二级入口 |
| Session 工作台 | Chat、Activity、Context、Agents 四个标签；Activity 筛选 Message、Run 和 Call；Chat 显示对话、流式输出、可执行错误和 Composer |
| Project/Workspace | Project 拥有 Task 和 Workspace；Active Workspace 驱动新 Session、Direct Call 与文件操作；既有 Agent 显示自身持久化绑定 |
| Session 归属 | Agent/Subagent 只在 Session 的 `Agents` 标签页管理；Files 保持 Project 入口并进入所选 Agent 的 Workspace |
| 合同类型 | `packages/contracts-types` 保存来源 commit、合同 digest、110 个错误码、118 条已注册 Route 和关键 wire 类型 |
| HTTP/SSE | `packages/api-client` 是唯一 `fetch` 所有者 |
| 状态 | `packages/domain` 保存连接、同步、事件、请求日志和流式 ring buffer |
| UI | `packages/ui-core` 保存 Mantine Provider、Dashboard、领域操作页、会话工作台、设置和诊断组件 |

主要入口是 `packages/ui-core/src/App.tsx`。默认入口是 `SessionComposer`；已选 Session 由 `ChatView.tsx` 和 `SessionSidePanel.tsx` 组成 Harness 工作台。Agent/Subagent 运行时管理位于 `Agents`，Message、Run 和 Call 记录位于 `Activity`。Settings 包含 General、Models、Runtime Roles、Policy、Tools、MCP 和 LSP；Diagnostics 包含 Overview、Runtime、Logs 和 APIs。

Tools 页面按 `kind=tool` 读取 Capability Catalog，并为每个工具提供 `eager`/`deferred` 选择。当前选择保存为浏览器本地偏好；它不会伪装成后端运行时配置，直到 `lens-core` 提供对应的配置覆盖合同。MCP 与 LSP 页面继续通过现有 `CFG-01`/`CFG-03` 配置文件 CAS 流程管理服务器。

Policy 页面选择一个 `policyPresets` 预设，按普通 Capability 行编辑 `read_only`、`workspace_write`、`external`、`ask`、`auto_approve` 或 `full_access`。空选择会删除该 Capability 的映射，因此不会把它提供给 LLM。`kind=command` 的 Capability 不进入普通策略表；它们在独立的 `slash_command_list` 区域提供 schema/描述，再由 `slash_command_run` 调用。

New Task 页面使用左侧当前 Project 和 Workspace，通过 `CORE-15` 读取同一组命名 Policy preset，并把 Workspace ID、preset 名称和首条用户消息分别提交到 `SES-02.workspace_id`、`SES-02.policy_preset` 和 `SES-02.initial_message`。创建后不得再通过 `AG-02` 重复发送首条消息。Policy value 不是可直接提交的 preset 名称。

New Task 和 Chat 的 Mode 控件把 `Plan` 映射到 `Plan` preset；缺少该名称时映射到 `Read`。它把 `Execute` 映射到 `Execute` preset；缺少该名称时映射到 `Write`。名称匹配不区分大小写，但请求必须保留 `CORE-15` 返回的原始名称。其他 preset 放在 More 菜单和 `/mode` 命令中；若两组别名都不存在，控件显示完整 preset 下拉框，不伪造 Plan 或 Execute。当前 Core 配置下，Plan/Read 允许读取、搜索和更新规划元数据，但不提供 Workspace 文件写入或终端执行能力；最终权限仍由对应 preset 定义决定。

New Task 的选择只进入 `SES-02.policy_preset`。既有 Chat 只更新当前 Agent，并通过 `CORE-25` 提交 `{expected_revision, policy_preset}`；Agent 有活动 Run 时不能切换。切换请求完成并由 `AG-01` 回读前，Mode 控件和消息发送保持禁用。前端不进行 optimistic update，也不新增 Session 级 mode 或 Core mode 实体。

`CORE-15.models[].credential_status` 是 Provider 可用性的唯一前端信号。值为 `missing` 时，New Task 和 Chat 禁止创建新模型工作并提供 Models 入口。失败 Run 只在错误为 `MODEL_STREAM_FAILED`、`PROVIDER_CREDENTIAL_MISSING` 或 `COMPACTION_FAILED` 时显示 Retry；ID、revision、模型引用和错误码默认放在 Technical details。

New Project 默认打开可见表单和 PRJ-09 服务端目录浏览器，支持多个绝对路径和创建缺失目录。PRJ-11 原生目录选择器保留为辅助按钮；取消后显示 `No folder selected.`。Project 树的 Workspace 动作打开完整 Workspace 管理器，而不是直接弹出原生目录选择器。

Call 的 `policy_review` 表示自动审核进行中，界面只显示等待状态。进入 `user_input` 后，界面读取 `user-question-v1`：Policy approval 通过 `CALL-07` 提交 `{decision}`，普通问题按合同提交 string 或 string[]；未知 prompt 保留显式 JSON fallback。

## 2. Route 覆盖

当前 Catalog 登记 118 条已在 `lens-core` 注册的显式 Route，共 118 条唯一 `method + path`。Fastify 派生 HEAD 不是业务能力。

- 已注册 Route 的领域入口分布在 Harness 主路径、`Operations*.tsx`、Settings 页面、Project Direct Call 工作台、同步控制器和 API client。
- APIs 页的 Reference 显示每条 Route 的 availability；按领域的 Route Console 可执行剩余低频或调试调用。
- `MAINT-01` 在 Runtime 页标记为 registered Route。请求要求用户确认并提交 `{confirm:true}`，客户端不自动重试。
- `pnpm contracts:check` 使用 TypeScript AST 比较相邻 `lens-core` checkout 的 Route 和错误码。`pnpm contracts:write` 更新来源 commit、合同 digest、计数和错误码快照。

## 3. 传输与身份边界

- `apps/`、`packages/domain` 和 `packages/ui-core` 禁止直接调用 `fetch`。
- 浏览器使用 `X-Lens-Client-Kind: browser` 和由稳定浏览器运行时特征确定性计算的 fingerprint；不使用随机 UUID 或 localStorage 生成 identity。Fingerprint 和 identity 都不是 secret。
- PairGate 显示稳定的等待状态和人工编辑 `config/pair.json` 的提示，不读取 Pair 文件。有限退避探测在后台执行，确认批准前不得切换成健康检查状态。
- Config 请求日志遮罩内容；身份 Header 不进入请求日志。
- Artifact 只能通过 ART-01 GET 下载；可选单 Range 由客户端显式输入。
- Direct Call 的结构化 Result 超过 inline 限制时，客户端按 `artifact_ids` 顺序读取 CORE-32 metadata，并通过 ART-01 补取首个 `application/json` Artifact；无法取得结构化内容时显示读取错误，不能把外置或截断结果显示为空集合。
- Project-scoped 请求使用 `X-Lens-Project-Id`；SSE 同时使用 `project_id` query。切换 Project 会取消并删除旧作用域 Query，清空旧 Snapshot/revision，并重新握手。每次同步循环保存 generation；旧 Project 的异步回调只有 generation 仍匹配时才能写入连接状态、Snapshot、revision 或 SSE buffer。

## 4. 幂等、revision 与分页

- `SES-02`、`AG-02`、`CALL-02`、`CORE-10`、`CORE-11` 和 `CORE-12` 使用服务端要求的 Idempotency-Key。
- Session 创建在 `sessionStorage` 中保留稳定请求键和完全相同的请求正文。响应丢失时，Task 空状态提供恢复入口；只有服务端成功重放或创建后才清除草稿。
- pending mutation 禁止重复提交；网络错误不自动重试。
- Task archive/restore/purge、Run cancel/retry、Call 决策、Context projection、Override 和 Capability load/unload 都使用后端返回的 revision CAS。
- cursor 保持不透明；分页冲突时丢弃 cursor 并读取第一页。
- Chat 使用 `CTX-01 direction=backward` 读取最新 100 条 Context Item。用户可以继续加载更早页面；页面在 UI 中按时间正序合并。
- Chat 使用 `CORE-06` 批量恢复 Message 正文。Message ID 先去重，再按每批最多 1000 条读取。

## 5. SSE 与同步

同步顺序固定为 health live、health ready、SSE 订阅、Snapshot。SSE 不 replay；sequence gap、epoch 变化、digest 变化、`snapshot_required` 或断开都会重新握手。`entity.changed` 通过 `read_route` 失效 Query，并根据归属字段补充 Session Snapshot、Run detail/timeline 和 Step output 的精确失效。`stream.delta` 写入按 step/attempt 分区的有界 buffer：每项最多 32,768 字符，最多保留 128 个未观察项，已观察项在取消订阅后清除。最终事实必须回读 Message 或 CORE-04。Project 切换会递增 generation；上一代仍在途的 health、ready、SSE、Snapshot 或 retry 完成后不得覆盖新 Project 状态。

Dashboard、Calls、History、Runtime 和 Context 页消费同一 Project 作用域的连接状态与 Query 缓存，不为同一实体建立第二事实源。Query key 使用 `client_id + project_id` 作用域。

Chat 始终读取活动或最近 Run 的 `CORE-02`。活动 Step 存在时读取 `CORE-04`，并叠加同一 step/attempt 的临时 SSE buffer。活动 Run 在 Step 快照到来前显示 `Thinking…`。用户位于底部附近时，新消息和流式输出保持底部可见；用户上翻后，页面不强制跳回底部。加载更早消息时，页面保持原有阅读位置。

Composer 在 IME 组合期间不处理提交快捷键。斜杠菜单存在可选项时拦截 Enter；没有匹配项时允许用户把以 `/` 开头的文本作为普通消息发送。

Call answer 草稿和展开状态按 `call_id` 保存，切换 Session 标签不会丢失。成功回答或 Call 进入终态时清除对应状态。状态表最多保留 128 个 Call。

## 6. 视觉系统

根目录 [design.md](../../design.md) 锁定现代极简运维风格与 Harness-first 工作台。左侧先显示 Project 和 Active Workspace，再显示 Task -> Session；Workspace 不成为树层级。对话和当前 Run/Call 状态优先。Session 顶部只显示 Chat、Activity、Context 和 Agents。Project Files 从 Project 入口打开并明确当前 Workspace；多根 Workspace 还必须显式选择当前 Workspace folder。密集事实、ID、revision、错误码和 JSON 默认收进 Technical details 或 Diagnostics。绿色只用于产品标识和健康状态。主操作沿用 Mantine 默认主题。深色为默认模式，用户可以显式选择浅色。动画只用于小范围反馈，并遵守 reduced motion。移动宽度必须使用单列布局，元素不得重叠。

Mantine 9 是 WebUI/GUI React 组件基线，并使用组件库默认主题。`packages/ui-core/src/theme.tsx` 只根据用户偏好选择深浅色，不覆盖 Mantine token 或组件默认值。`tokens.css` 只负责工作台布局和领域视图，不得重定义 Mantine 的按钮、输入、选择、Modal 或 Tabs 主题。正常工作流只展示对象、状态、错误和动作。Prompt、Schema 与实现说明只进入文档或诊断页。移动端 Session header 使用单列 Grid，并为固定 Burger 预留空间；长标题可以换行，状态 Badge 不参与收缩。组件属性和 Facet CSS 的边界见 [WebUI 组件系统决策](./ui-component-system-decision.md)。统一术语见 [UI 术语表](./ui-terminology.md)。

`App.tsx` 只负责应用壳、导航 reducer 和功能入口。Session、Diagnostics、Project 工具和 Settings 页面各自位于独立模块；低频 Diagnostics、Settings 和 Project 工具使用动态导入。样式入口按 cascade 顺序导入 `packages/ui-core/src/styles/` 下的功能层文件，不依赖 Mantine 私有类名。

## 7. 运行

开发端口为 `4173`；Vite 将 `/health` 和 `/api` 代理到未设置时的 `http://127.0.0.1:4317`：

```powershell
pnpm run dev
```

生产部署必须为 `/health` 和 `/api` 提供同源 reverse proxy。

## 8. 验证状态

2026-08-30 已通过：

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test`
- `pnpm run build`
- Playwright Chromium 直接连接原生 `lens-core`，未使用 digest 兼容代理；readiness/SSE/Snapshot 进入 `Synchronized`
- New Project 显示可见表单、PRJ-09 服务端目录浏览器和辅助原生选择器；Project 树从当前或其他 Project 打开 Workspace 管理器时都保留创建表单
- `SES-02` 请求包含唯一 `initial_message`，创建期间没有 AG-02 请求；页面只出现 1 条 user Message 和 1 条目标 Assistant 回复
- Project Files 的 CALL-02 请求包含 `workspace_id` 且省略 `session_id`；Direct Call 成功完成
- `ask_user` 显示问题和单选项，CALL-07 提交标量答案；Policy 页面显示 `workspace_write`、`full_access`，不显示废弃的 `project_write`
- Settings 和 Diagnostics 从独立入口打开；Models Provider 无变更保存返回 200，显示 `Saved. Changes are active.`，保存后仍为 `Synchronized`
- `CORE-15` 返回 `codex-audit` 的 `credential_status=available` 且不包含 credential value；旧 `MODEL_STREAM_FAILED` 通过 AG-04 创建 sibling Run 并完成，成功后 Chat 不再显示旧失败提示
- 简化界面 Playwright 验收 21/21：桌面四个 Session 标签、四个 Activity 筛选、Settings/Diagnostics 分流和 390x844 无横向溢出；console warning/error 与 HTTP 4xx/5xx 均为 0
- 移动端 `390x844` 的 Models、New Project 和 Workspace Manager 无可见元素越界；Models 的 document/content scroll width 均为 390，Add provider 位于 24 至 366 px
- 浏览器控制台没有 warning/error，联调期间没有 HTTP 4xx/5xx 响应
- 生产构建主入口约 280 kB；Diagnostics、Project Modal 和各 Settings 页面为独立动态 chunk

长时间重连、高频流式负载、维护周期真实数据和各平台原生目录选择器仍属于独立交付验证范围。需求与证据映射见 [requirements-traceability.md](./requirements-traceability.md)。
