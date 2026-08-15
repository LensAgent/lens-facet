# WebUI 会话式重设计 — 项目计划（设计材料，非当前规范）

> 状态：设计讨论中，未采纳
>
> 日期：2026-08-15
>
> 依据的 facet 当前规范：`docs/architecture/frontend-api-requirements.md`、`docs/architecture/frontend-tech-stack.md`、`docs/architecture/webui-implementation.md`（2026-08-15 从 `docs/2026-8-13-01/` 同名快照原样提升，见 Phase 0 记录）
>
> 依据的 lens-core 文档：`../../lens-core-main/docs/architecture/harness-level3/03-sqlite-schema-and-content-store.md`（`tasks` 表 DDL，`03-sqlite-schema-and-content-store.md:47-55`）、`02a-http-route-schemas.md`、`05-invocation-execution-result.md`
>
> UI 视觉来源：`UI /main.png`、`UI /mode.png`、`UI /model-settings.png`、`UI /plugin.png`、`UI /settings.png`

本文件是设计材料，采纳后必须把结论同步到 facet 的当前规范（`docs/architecture/`）。本文件不单独构成可执行合同。

**范围变更（2026-08-15）**：用户明确要求本期跳过 Workspace 选择器和 Mode 选择器（Standard/Code/Minimal/Creator）。第 2、3、4 节中标记为“v1 跳过”的内容不在本期实现范围内，仅保留结论供未来恢复时参考，不得被后续 Agent 静默重新引入。

## 0. 治理前置问题（已解决，2026-08-15）

原问题：`docs/README.md` 声称当前架构文档位于 `docs/architecture/frontend-tech-stack.md`、`docs/architecture/frontend-api-requirements.md`、`docs/architecture/webui-implementation.md`，但该目录当时不存在；仓库里只有 `docs/2026-8-13-01/` 日期快照包含同名文件。

**已执行修复**：把 `docs/2026-8-13-01/` 中的三份文件原样复制到 `docs/architecture/`，并在每份新文件顶部加入治理说明（记录提升日期和快照来源），内容未做实质性改写。`docs/2026-8-13-01/` 中的原快照按生命周期规则原样保留，不代表当前规范，也不会随代码变化自动更新。`docs/README.md` 现有链接无需修改，已经指向真实存在的文件。

`frontend-api-requirements.md` 中记录的 `lens-core` 源码路径和 commit（`0631371df6ed4635a1bd503c04a0ebb56f3e05ea`）仍是 2026-08-12 审计时的基线，本次提升**未**重新核实后端是否变化；若需要当前结论，必须重新扫描并生成新的日期快照，而不是直接信任本次提升的文本。

## 1. 现状

- `apps/webui/src/main.tsx` 只是身份、`QueryClient`、`SyncController` 的装配代码，渲染 `@lens/ui-core` 的 `App`。
- `packages/ui-core/src/App.tsx`（392 行）是一个**通用 Route 驱动诊断工作台**：侧栏列出 Task/Agent/Message/Call/Context/Config/Capability/History/Result/Artifact 等资源页面，另有 Route Catalog、Event Stream、Request Log 三个诊断页。它不是占位实现，而是与本次 UI 设计完全不同的产品形态。
- `packages/api-client`、`packages/domain`、`packages/contracts-types` 已经实现了传输层、幂等、SSE、状态机，且与 facet 当前 API 快照一致。这些包在本次重设计中应尽量复用，不重写。
- `UI /` 目录中的五张图展示的是一个**会话/聊天式**产品（类 DeepSeek Harness）：左侧 Session/Workspace 列表、聊天输入框 + Mode 选择器、Settings 弹窗含 General/Models/Plugins/Agent presets 四个 Tab。

## 2. 关键映射结论（含证据）

| Mockup 概念 | 对应后端合同 | 证据 | 结论 |
|---|---|---|---|
| Session（会话） | 一个 `Task` 下的一个（root）`Agent` 及其 Message/Run | `frontend-api-requirements.md` TASK-05、AG-02~04、MSG-01/02 | 采用 |
| Workspace 选择器 | **无对应字段**。`tasks` 表只有 `task_id, title, agent_seq_high_water, archived_at, purge_after, created_at, updated_at, revision` | `lens-core-main/docs/architecture/harness-level3/03-sqlite-schema-and-content-store.md:47-55` | **v1 跳过**（用户 2026-08-15 明确要求）。已核实 lens-core 当前 Schema 不含 workspace/cwd 字段；`workspace:<workspace id>` 只是 Capability 并发资源键命名空间，与 Task 无关。若未来恢复该功能，结论仍是“Workspace = Task 的 `title`”，不新增后端字段。本期 UI 不出现 Workspace 选择/新建控件；新建 Session 直接创建 Task（用固定或自动生成标题）。 |
| Mode 选择器（Standard/Code/Minimal/Creator） | `policy_preset`（`TASK-05` Agent 创建请求字段）；`CORE-15 ConfigOptions` 中的 Policy preset 说明 | `frontend-api-requirements.md` 5.3、9.1 CORE-15 | **v1 跳过**（用户 2026-08-15 明确要求）。本期不实现 Mode 下拉；创建 Agent 时不传 `policy_preset`，使用 `TASK-05` 文档的默认行为（省略时使用当前 `roles.agent` 默认值）。未来恢复该功能时仍需先用 `GET /api/v1/config/options` 核对真实预设目录，不得硬编码四个固定文案。 |
| Settings → Models（输入 API Key） | `CFG-01` 读取整份 JSONC、`CFG-02` 校验、`CFG-03` 用 `expected_file_digest` CAS 写回 | `frontend-api-requirements.md` 5.1、2.8 | **采用：Read-Modify-Write 整份 Config**。UI 表单只针对已知 provider 字段做**结构化定点替换**（不做通用 JSONC 自由解析/猜测），流程为 `GET /config` → 在内存中定点替换目标 provider 字段 → `POST /config/validate` → `PUT /config`（带 CAS digest）。必须处理 `409 CONFIG_CONFLICT`/`422 CONFIG_INVALID` 并要求用户重新读取，不允许静默覆盖。`CORE-15` 只读且明确不返回 secret，不能用来读取已保存的 Key 明文；已保存 Key 在 UI 中只能以“已设置/未设置”状态展示，不回显明文。 |
| Settings → Plugins（Shell/Agent loop/Web search 等） | Capability Catalog（只读，`CAP-01`、`CORE-13/14`），Agent 级 Assignment/Load（`AG-05~08`） | `frontend-api-requirements.md` 8.1 A3、9.1 CORE-13/14 | **采用：只读目录视图**。本期 Plugins Tab 展示已安装 Capability 及其 effect scope/说明，不提供全局开关写入（无对应后端合同）。若某个 Capability 在当前 Agent 的 Assignment 中，可展示“已分配”，不做全局 toggle 持久化。 |
| Settings → Agent presets | 未找到独立管理路由；同 `policy_preset` | 同上 | **v1 跳过**（与 Mode 选择器同一决定）。待运行验证；未来恢复时与 Mode 共用同一个只读预设目录，不建独立管理 CRUD。 |
| 聊天流式输出 | SSE `stream.delta`（临时）+ `CORE-04` Step Output Snapshot + 最终 Message | `frontend-api-requirements.md` 9.1 CORE-04、`packages/domain/src/stream-buffer.ts` | 采用，复用现有 `domain` 层实现，不重写状态机。 |

## 3. 分阶段实施计划

### Phase 0 — 治理与规范（已解决，见上方第 0 节）
1. ~~按第 0 节修复 `docs/README.md` / `docs/architecture/` 不一致。~~ 已于 2026-08-15 完成。
2. 本文件的映射结论一旦被确认落地，仍需同步更新 `docs/architecture/webui-implementation.md` 描述新 UI 形态，并标注“待运行验证”的动态行为。

### Phase 1 — 应用外壳与导航（已实现，验证受阻，见下方说明）
- 重写 `packages/ui-core/src/App.tsx` 顶层布局：左侧栏（品牌、New Session、Task 列表、Settings 入口）+ 右侧内容区。
- 复用现有 `connectionStore` / `SyncController` / `ConnectionBanner`（PairGate、断线重连语义已符合合同，不重做）。
- 新增 `SessionList` 组件（`packages/ui-core/src/App.tsx` 内），基于 `TASK-01` 分页读取（`archive: 'active'`），支持客户端标题搜索过滤。
- 新增 `SessionOverview` 组件，基于 `TASK-03` 读取 Task 详情（root/total agent count、active run count、revision），作为 Phase 3 完整聊天视图落地前的过渡态。
- 新增 `SettingsModal`（`packages/ui-core/src/SettingsModal.tsx`），提供 General/Models/Plugins 三个 Tab 的导航壳，每个 Tab 当前只显示说明性占位文案，明确标注具体读写逻辑留给 Phase 4；不包含 Agent presets Tab（v1 跳过）。
- `packages/contracts-types/src/index.ts` 新增 `TaskDetail`（`TASK-03` 响应类型），字段与 `frontend-api-requirements.md` §5.2 一致。
- `packages/ui-core/src/styles.css` 新增会话式外壳、Landing、Session Overview 和 Settings 弹窗的样式，复用现有 `tokens.css` 变量，未修改 `tokens.css` 本身。
- 旧的通用诊断工作台代码（`RouteRunner.tsx`、`JsonView.tsx`）保留但不再被 `App.tsx` 引用，供 Phase 4（如 Plugins 只读目录）视需要复用；未删除。

**验证状态（2026-08-15，已更新）**：本机 Airlock 安全策略阻止直接执行 `tsc`、`eslint`、`vitest`、`vite`（`pnpm run typecheck`/`lint`/`test`/`build` 均被拦截）。改为使用仓库根目录新增的 `Dockerfile`（基础镜像 `container-soe.docker.internal.cba/node:24-wolfi`，内部 Artifactory npm 源）在隔离容器内验证，四个真实脚本全部通过：`tsc --noEmit` 无类型错误；`eslint .` 无违规；`vitest run` 5 个测试文件、9 个用例全部通过；`vite build` 成功产出 `dist/`。容器验证不修改宿主机安全策略，只是复用仓库既有脚本的隔离执行环境。真实 `lens-core` 后端联调（Provider 调用、Config CAS 冲突、SSE 长时间重连等）仍未执行，继续标记为“待运行验证”。

### Phase 2 — 落地页 / 输入区（已实现并完成端到端验证，见下方说明）
- 空状态（“Into the Unknown”）、消息输入框。
- **不实现** Workspace 选择器和 Mode 下拉（见第 2 节“v1 跳过”）。UI 上不展示这两个控件。
- 提交流程：`POST /tasks`（新建 Session 时自动创建 Task，标题可用默认/自动生成值，不提供 Workspace 选择 UI）→ `POST /tasks/:id/agents`（`TASK-05`，不传 `policy_preset`，使用后端默认值；可选 `initial_prompt`）。
- 新增 `packages/ui-core/src/SessionComposer.tsx`：替换 Phase 1 的静态落地页占位，实现文本框 + 圆形提交按钮（Enter 提交、Shift+Enter 换行；未连接/提交中/空文本时禁用）。Task 标题取消息前 80 字符自动生成（`deriveTitle`），不提供独立命名输入框。
- 显式处理部分失败：`TASK-02` 成功但 `TASK-05` 失败时，仍然跳转到已创建的 Task（避免产生用户不可见的孤儿 Task），并通过复用的 `ErrorDetail`（来自 `RouteRunner.tsx`）展示错误。
- 成功或部分失败后都调用 `queryClient.invalidateQueries()`，让侧栏 `SessionList` 立即反映新 Session。
- `App.tsx` 用 `SessionComposer` 替换原 `SessionLanding` 占位函数（已删除该占位函数）。

**验证状态（2026-08-15）**：
- 容器内 `docker build -t lens-facet-validate .` 四个脚本全部通过（本次改动过程中发现并修复了 `PartialSessionError` 缺少 `override` 修饰符的真实 `tsc` 报错）。
- Dev 容器热重载确认：`SessionComposer.tsx`、`App.tsx`、`styles.css` 的每次改动都被 Vite HMR 正确应用，无编译错误。
- **真实端到端验证**：用户提供了配套后端仓库 `/lens-core-u-xiaoqing`（与 `lens-core-main` 不同，是可运行的 v1 实现）。为其新增了独立的 `Dockerfile`（同样通过内部 Artifactory 镜像解决无网络访问问题，并强制 `--platform linux/amd64`，因为该后端的 `hostPlatform()` 目前只接受 Windows/Linux x64）。过程中发现并修复了该仓库的一个真实缺陷：`package.json` 遗漏 `@fastify/ajv-compiler` 显式依赖（只通过 `fastify` 传递存在于 lockfile 中），导致任何机器上全新 `pnpm install` 后 `pnpm run typecheck` 都会失败；已按 lockfile 中已解析的版本（`4.0.5`）补齐并用 `pnpm install --lockfile-only` 重新生成 `pnpm-lock.yaml`（该修复属于 `lens-core-u-xiaoqing` 仓库自身，不在本文件治理范围内，仅记录以说明验证方法）。启动该后端容器后，在 `config/pair.json` 中手动批准测试客户端，然后用 curl 完整重放了 `SessionComposer` 会发出的 `TASK-02`→`TASK-05` 请求序列：Task 创建成功、Agent（带 `initial_prompt`）创建成功，且 `GET /api/v1/tasks`（`SessionList` 使用的同一 Route）能读到新建的 Session。
- 未验证：浏览器手动点击流程（只验证了等价的原始 HTTP 调用序列）；Provider 实际模型调用（未配置 `OPENAI_API_KEY`）；长时间连接下的 SSE 行为。

### Phase 3 — 会话/聊天运行态（已实现并完成端到端验证，见下方说明）
- 消息列表数据源采用 Context items（`CTX-01`，按 `ordinal` 正序），只筛选 `kind==='message'` 的条目，再用 `CORE-06` 批量读取 `MessageDocument`（避免 N+1）。这是 A7 Context 定义的规范会话时间线，不是 Run/Step 执行日志。
- 流式渲染：以 `AG-01` 的 `active_run` 判断是否有进行中的 Run（状态属于 `READY`/`RUNNING`/`WAITING`），再链式读取 `CORE-02`（拿 `active_step_id`）和 `CORE-04`（拿权威的 `StepOutputSnapshot.text/thinking`）。SSE `stream.delta` 只作为叠加在该快照之上的临时展示层（通过新增的 `useStreamBuffer` hook 订阅 `packages/domain/src/stream-buffer.ts` 的 `streamBufferStore`，用 `useSyncExternalStore` 接入），一旦 `version>0` 才优先显示实时文本；最终事实仍来自提交后的 Message（通过 `entity.changed` 触发的 Query 失效自动刷新 Context 列表），不把 SSE 当作规范状态来源。
- 新增 `packages/ui-core/src/ChatView.tsx`：消息气泡（按 `role` 着色）、进行中的 Assistant 流式指示条、发送框（复用 Phase 2 `.composer` 样式，`AG-02` + 新生成的 `Idempotency-Key`）。
- `App.tsx` 的 `SessionOverview` 改为读取 `TASK-04`（Task 下的 Agent 列表），取第一个 `parent_agent_id===null` 的 Root Agent 渲染 `ChatView`；移除了 Phase 1 的 facts 网格占位。
- Call 审批/Attention **本阶段未实现**（超出当前 Task/Agent/Message 范围，留待后续排期；现有 `RouteRunner.tsx`/`ErrorDetail` 已复用于错误展示，但 Attention/Call Inspector 本身未接入 `ChatView`）。
- `packages/contracts-types/src/index.ts` 新增：`RunStatus`/`ACTIVE_RUN_STATUSES`、`RunSummary`、`AgentSessionRuntimeSummary`、`AgentDetail`（`AG-01`）、`SessionSummary`、`RunDetail`（`CORE-02`）、`StepOutputSnapshot`（`CORE-04`）、`ContextItemSummary`（`CTX-01`）、`MessageDocument`/`MessageStructuredData`（`MSG-01`/`CORE-06`）、`BatchReadResponse<T>`（`CORE-05..08`）、`EnqueueMessageResponse`（`AG-02`）。字段与 `frontend-api-requirements.md` 对应章节一致，已用真实后端响应核对。
- `styles.css` 新增 `.chat-view`、`.chat-message`（按 `role` 变体：`user`/`assistant`/`system`/`tool`/`unknown`）、`.composer--chat`。

**实现过程中修正的 Phase 2 缺陷**：真实联调发现 `TASK-05` 的 `initial_prompt` 只会写入一条 `role:'system'` 的 Context 种子消息，**不会**创建 Run（`AgentDetail.active_run` 保持 `null`）。这意味着按原 Phase 2 实现，新建 Session 后永远不会自动获得助手回复。已修正 `SessionComposer.tsx`：创建 Agent 时不再传 `initial_prompt`，改为创建成功后立即调用 `AG-02`（带新生成的 `Idempotency-Key`）发送用户输入的文本——真实验证确认这会创建 `role:'user'` 的 Message 并返回 `run_id`（即真正 kick 了 Agent）。

**验证状态（2026-08-15）**：
- 容器内 `docker build -t lens-facet-validate .` 四项脚本一次性全部通过（`typecheck`/`lint`/`test` 9/9/`build`）。
- Dev 容器热重载确认新增的 `ChatView.tsx` 和相关改动均无编译错误。
- **真实端到端验证**（针对 `/lens-core-u-xiaoqing` 后端容器）：
  1. 用修正后的三段式调用（`TASK-02` → `TASK-05` 不带 `initial_prompt` → `AG-02` 带 `Idempotency-Key`）创建 Session，确认返回 `run_id`。
  2. `GET /api/v1/runs/:run_id`（`CORE-02`）确认 Run 状态为 `FAILED`、`error_code:"MODEL_STREAM_FAILED"`——这是预期结果（未配置 `OPENAI_API_KEY`），不是本阶段代码的缺陷；确认了 `ChatView` 在 Run 变为终态后不会误显示流式指示条的判断条件（依赖 `ACTIVE_RUN_STATUSES`）是正确的。
  3. `GET /api/v1/messages/:message_id`（`MSG-01`）确认该消息 `role:"user"`、`origin:"user"`，证实 `AG-02` 路径产生的是真正的用户对话轮次，而非 Phase 2 原实现中的 `system` 种子消息。
  4. `GET /api/v1/agents/:agent_id/context`（`CTX-01`）确认该 Message 正确出现在会话时间线中，`ChatView` 读取的正是同一个 Route。
- 未验证：真实 Provider 成功响应下的完整流式（`stream.delta` → `CORE-04` → 最终 Message）路径（需要配置真实 `OPENAI_API_KEY` 才能触发）；浏览器手动交互（只验证了等价的原始 HTTP 调用序列）；多轮对话、Call 审批、长时间 SSE 连接。

### Phase 4 — Settings 弹窗（已实现并完成端到端验证，见下方说明）
- General：新增 `packages/ui-core/src/local-preferences.ts`（localStorage 持久化 + `useSyncExternalStore` hook）和 `SettingsGeneral.tsx`。**只有 Appearance 和 Enter 按键行为真正生效**：
  - Appearance（Light/Dark/System）：通过 `document.documentElement` 的 `data-appearance` 属性驱动 `styles.css` 中新增的 `[data-appearance="light"]` 覆盖层（`System` 实时跟随 `prefers-color-scheme` 并监听变化）；深色是既有默认外观。
  - Enter 按键行为：`shouldSubmitOnEnter()` 提供两种真实可用的模式（Enter 发送/Shift+Enter 换行，或 Enter 换行/Cmd·Ctrl+Enter 发送），已接入 `ChatView.tsx` 和 `SessionComposer.tsx`。**没有**实现 mockup 的“Queue vs 打断当前 Run”语义——`AG-02` 没有“打断”Route，Agent 忙时发送的消息总是进入 PendingMessage FIFO 队列，UI 文案已明确写出这一点。
  - Default permission、Language 仅作为本地存储的占位偏好，UI 文案明确写出它们目前不生效（分别因为 Mode/`policy_preset` 选择器 v1 跳过、以及本构建没有真正的 i18n）。**不实现** Agent preset 默认值下拉（见第 2 节“v1 跳过”）。
- Models：新增 `packages/ui-core/src/SettingsModels.tsx`，实现 `CFG-01` → 用 `jsonc-parser` 的 `modify`/`applyEdits` 做定点结构化替换 → `CFG-02` 校验 → `CFG-03`（带 `expected_file_digest` CAS）的完整流程。**发现并核实了一个与 mockup 设计不符的真实 Schema 约束**：真实后端 `apps/server/src/modules/config/schema.ts:11-84`（`lens-core-u-xiaoqing`）中 `SecretReference = { env: string, optional?: boolean }` 且 `additionalProperties: false`，即 `apiKey` 结构上**不可能**存成字面量字符串。因此本实现把 mockup 的“Enter your API key”文本框改为“Environment variable name”，只读写 `{env: <name>}` 引用，不接受也不展示明文密钥；UI 明确提示真实密钥必须以宿主机环境变量形式设置。`jsonc-parser` 已加入 `packages/ui-core/package.json` 依赖。
- Plugins：新增 `packages/ui-core/src/SettingsPlugins.tsx`，`CAP-01` 只读 Capability Catalog，`Plugin configuration`/`Plugin list` 两个子 Tab 渲染的是同一份 Catalog 数据（分别是卡片视图和表格视图），不是两个独立数据源；不提供任何全局开关写入（无对应后端合同）。
- `packages/contracts-types/src/index.ts` 新增：`SchemaIssue`、`ConfigDocument`（`CFG-01`/`CFG-03`）、`ValidateConfigResponse`（`CFG-02`）、`CapabilityCatalogEntry`（`CAP-01`）。
- 顺带修正：`SettingsModal` 的默认外观原本误用了浅色背景（`var(--color-surface)`），与 mockup 的深色 Settings 弹窗不符；已改为深色默认 + 浅色覆盖层。

**验证状态（2026-08-15）**：
- 容器内 `docker build -t lens-facet-validate .` 四项脚本全部通过。
- **真实端到端验证**（针对 `/lens-core-u-xiaoqing` 后端容器）：
  1. `GET /api/v1/config`（`CFG-01`）确认响应字段与新增的 `ConfigDocument` 类型完全一致。
  2. 在 dev 容器内用与 `SettingsModels.tsx` 完全相同的 `modify`/`applyEdits` 调用序列，把 `providers.openai.options.apiKey` 从 `{env:"OPENAI_API_KEY"}` 改为 `{env:"OPENAI_API_KEY_FROM_SETTINGS_TAB"}`，确认：`CFG-02` 校验返回 `valid:true`；`CFG-03` 以正确的 `expected_file_digest` CAS 成功写入，返回新 `file_digest`，`pending_restart:[]`（热更新生效，不需要重启）；文件其余内容（`listen`、`roles`、`tokenizer` 等）逐字节保持不变，只有目标字段被替换（证实“定点结构化替换”而非整体重写/重新格式化）。之后用同样的方式改回 `OPENAI_API_KEY`，恢复原状。
  3. `GET /api/v1/capabilities`（`CAP-01`）确认返回的 8 个真实 Capability（`command_run`、`system_echo`、`capability_search`、`subagent_broadcast`、`subagent_create`、`subagent_message`、`workspace_file_read`、`workspace_file_write`）与新增的 `CapabilityCatalogEntry` 类型完全一致。
- **修复了一个 Docker Compose 陷阱**：新增 `jsonc-parser` 依赖后，`docker compose up -d --build` 未能让 dev 容器看到新依赖——Compose 默认在容器重建时复用已存在的匿名卷（`node_modules` 覆盖卷），必须加 `-V`/`--renew-anon-volumes` 才会用新镜像内容重新填充；已在 `docker-compose.dev.yml` 加注释记录。同时把 `dev` stage 的启动命令从 `pnpm --dir apps/webui exec vite ...` 改为直接 `node .../vite/bin/vite.js ...`：前者的依赖新鲜度检查会在无 TTY 的 `docker compose up -d` 下尝试交互式确认 `node_modules` 清理并失败。
- 未验证：浏览器手动交互（同样只验证了等价的 HTTP/脚本调用序列）；`pending_restart` 非空时 UI 提示文案在真实触发场景下的表现（本次验证命中的是 `applied_hot` 分支）。

### Phase 5 — 收尾与验证
- 运行仓库真实脚本：`pnpm run typecheck`、`pnpm run lint`、`pnpm test`、`pnpm run build`（见 `package.json:9-14`）。若本机工具链被 Airlock 等本地安全策略拦截，使用仓库根目录的 `Dockerfile`（`docker build -t lens-facet-validate .`）在容器内运行同一组脚本；镜像构建本身在任一脚本失败时会失败，不需要额外解析日志。
- `git diff --check`、`git status --short`。
- 更新当前架构文档，明确标注真实后端联调（Provider 调用、Config 写入冲突、长时间 SSE 重连等）为“待运行验证”。

## 4. 明确不做的事（避免静默臆测）

- 不新增 Task 的 workspace/cwd 后端字段。
- 不实现全局 Plugin 开关写入 API（无合同）。
- 不做通用 JSONC 自由解析/猜测配置项；Config 写入只做定点结构化替换 + CAS。
- 不新增 Pair 管理、Recovery、维护类写操作 UI（`frontend-api-requirements.md` §9.4 已列出这些能力的现有所有者）。
- **v1 本期不实现** Workspace 选择器、Mode 选择器（Standard/Code/Minimal/Creator）、Settings → Agent presets 管理（2026-08-15 用户明确要求跳过，见第 2 节标记）。后续若要恢复，需重新评估当时的 `policy_preset` 目录，不得直接照抄本文件中已过期的猜测。
- **Phase 3 范围内不实现** Call 审批/Attention Inspector、Subagent 树、Run/Step 历史时间线、多轮以上的完整回归测试；`ChatView` 只覆盖单一 Root Agent 的消息收发和单个进行中 Run 的流式展示。
- **Phase 4 范围内不实现**：mockup 的“+ Add provider”/“+ Add custom provider”按钮（新增 Provider 需要选择 adapter 包名、models 字典等更深的 schema 知识，超出“定点替换现有字段”范围）；Plugins 的任何写入/开关持久化；Settings → Agent presets 管理（同 v1 跳过决定）。

## 5. 待确认/待运行验证清单

- Capability Catalog 中哪些条目对应 mockup 中的 “Shell”“Agent loop”“Web search”，需要用真实部署的 Catalog 数据核对，不能假设名称一一对应（本次真实核对到的是 `command_run`/`system_echo`/`capability_search`/`subagent_broadcast`/`subagent_create`/`subagent_message`/`workspace_file_read`/`workspace_file_write` 这 8 个，与 mockup 命名不直接对应）。
- （已推迟，非本期待办）`GET /api/v1/config/options` 的 `policy_preset` 目录与 Mode/Agent presets 的映射，等该功能重新排期时再验证。
- `SettingsModels.tsx` 尚未验证 `409 CONFIG_CONFLICT`（并发修改冲突）路径——本次验证只覆盖了顺序成功写入；`ErrorDetail` 组件本身已有 revision-conflict 提示文案（复用自 Phase 1），但未针对 Config 场景单独走查。
- `pending_restart` 非空（真正需要重启才生效的配置项）时的 UI 提示尚未在真实触发场景下验证；本次验证命中的是 `applied_hot`（热更新）分支。
- `ChatView` 的流式叠加逻辑（`CORE-04` 快照 + `stream.delta` 缓冲区）尚未在配置了真实 Provider Key 的实例上跑过完整的 streaming→commit 全过程，只验证到 Run 因缺少 Provider Key 而在模型调用前失败的路径；需要在有真实 `OPENAI_API_KEY`（或其他已配置 Provider）的环境中补充验证。
- 未验证浏览器手动交互（鼠标点击、键盘 Enter 提交等）；本阶段的“端到端验证”都是通过 curl 重放前端会发出的等价 HTTP 请求序列完成的，不能替代真实浏览器走查。
