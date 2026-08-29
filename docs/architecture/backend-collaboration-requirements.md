# lens-facet 后端协作与演进需求

> 状态：当前后端协作需求总表
>
> 日期：2026-08-30
>
> 当前后端基线：`lens-core/u/tuna@0dba62ff8bfe8e01710860e6fe7af5108ae156f1`
>
> 适用范围：`lens-facet` WebUI、GUI、TUI 与 `lens-core` 的资源模型、HTTP、SSE、数据、权限、运行时和平台协作。

## 1. 文档职责

本文是 facet 后端协作需求的统一入口。它记录当前前端目标、已采用合同、当前后端缺口、兼容适配和后续候选需求。

本文不把候选需求视为永久排除项。任何候选需求都可以在完成合同、实现、迁移和验证后进入当前能力集合。

逐 Route 的请求字段、响应字段、错误码和 wire 示例继续维护在 [frontend-api-requirements.md](./frontend-api-requirements.md)。该文档是客户端适配合同。本文是后端协作范围和演进顺序的总表。

除非标记为“已采用”或“已验证”，本文中的后端行为都属于目标合同或“待运行验证”。`lens-core` 的源码事实、facet 当前实现和目标合同必须分别记录。

## 2. 产品资源模型

前端必须以以下资源关系作为主模型：

```text
Project
  Workspace (1..N)
  Task
    Session
      Root Agent
        Subagent
```

左侧导航只展示 `Project -> Task -> Session`。Agent 和 Subagent 在所选 Session 的 Inspector 中管理。Workspace 是 Project 拥有的属性，不是导航层级；它保存一个或多个实际操作系统文件夹路径，并为绑定 Agent 提供默认工作环境。Session Transcript、Context、Runs、Calls 和 Agent Tree 属于 Session。

后端返回的实体引用必须在适用时包含以下归属字段：

```ts
interface OwnershipScope {
  project_id: string
  task_id: string
  session_id: string
  agent_id?: string
}
```

所有跨层读取、写入、权限判断、事件失效和审计记录都必须使用同一归属链。客户端不能通过选中的 Root Agent 猜测 Session 或 Project 的所有权。

## 3. 当前后端合同与协作能力

### 3.1 Project 身份和作用域（已采用）

当前后端已经提供稳定的 `project_id` 和 Project 资源。Project 摘要包含：

```ts
interface ProjectSummary {
  project_id: string
  name: string
  revision: number
  archived_at: string | null
}
```

当前已注册 Route：

| Route | 需求 |
|---|---|
| `PRJ-01` 至 `PRJ-08` | Project 列表、创建、详情、名称 CAS 更新、归档、恢复、Task 列表和 Project 内创建 Task。 |

当前前端的 `workspaceBrowsePaths[JSON.stringify([project_id, workspace_id])]` 只是文件浏览器在各 Project/Workspace pair 内的本地绝对起始位置。读取时兼容旧的 `workspaceBrowsePaths[workspace_id]`，首次保存或错误恢复后迁移到复合键并删除旧键。多根 Workspace 先显式选择一个 folder，再以绝对路径调用文件 Capability，避免不同根目录中的同名相对路径产生歧义。该偏好不能代替服务端 Project/Workspace 身份，也不能改变服务端保存的 Workspace 路径。

### 3.1.1 Project-owned Workspace（已采用）

Workspace 通过 Project-scoped Route 管理。每个 Project 至少有一个不可删除的默认 Workspace；每个 Workspace 的 `paths` 是按顺序保存的、由 Executor 校验过的绝对目录。第一个路径是相对文件、命令和 Git 操作使用的 primary path，绝对路径可以定位到 Workspace 的任一已配置目录。

```ts
interface WorkspaceSummary {
  workspace_id: string
  project_id: string
  name: string
  is_default: boolean
  paths: string[]
  revision: number
}
```

`WSP-01` 至 `WSP-05` 分别提供 Workspace 列表、创建、详情、revision CAS 更新和删除。删除只允许空闲的非默认、未被 Agent 使用的 Workspace。Root Agent 默认绑定 Project 默认 Workspace；Subagent/Fork 继承来源 Agent Workspace；空闲 Agent 可以通过 `PATCH /api/v1/agents/:agent_id` 切换到同 Project 的其他 Workspace。Project Registry 中的 `initial_workspace_paths` 只负责首次 bootstrap，之后以 SQLite Workspace 记录为准。

### 3.2 First-class Session（已采用）

当前后端已经把 Session 作为独立资源公开。Session 创建与 Root Agent、Assignment 和初始 Run 保持同一写边界。

```ts
interface SessionSummary {
  session_id: string
  project_id: string
  task_id: string
  title: string
  root_agent_id: string
  status: 'ready' | 'running' | 'waiting' | 'completed' | 'failed' | 'archived'
  active_run_count: number
  updated_at: string
  revision: number
}
```

当前已注册 Route：

| Route | 需求 |
|---|---|
| `SES-01` 至 `SES-07` | Session 列表、原子创建、详情、标题 CAS 更新、归档、恢复和有界 Snapshot。 |
| `SES-08` 至 `SES-09` | Session Agent Tree 读取和 Session-scoped Subagent 创建。 |

Session 列表必须直接表达状态、Root Agent、运行数量和更新时间。客户端不能从 Task Agent 分页的偶然顺序推导 Session 列表。

### 3.3 Agent 和 Subagent 归属（已采用基础合同）

每个 Agent 必须同时保存 `project_id`、`task_id` 和 `session_id`。Root Agent 的所有者是 Session。Subagent 与 Root Agent 共享 Session，并通过 `parent_agent_id` 建立父子关系。

当前已注册 Route：

| Route | 需求 |
|---|---|
| `SES-08`、`SES-09` | 返回完整 Agent Tree，并在同一 Session 中创建带 Assignment 和 Run 关联的 Subagent。 |
| `PATCH /api/v1/agents/:agent_id` | 更新用户可编辑的 Agent 元数据和显示名称，并使用 Agent revision CAS。 |
| `GET /api/v1/agents/:agent_id/capabilities` | 支持 Session 作用域的授权和事件失效。 |
| `POST /api/v1/agents/:agent_id/capabilities/refresh` | 按 Session、Task 和 Agent 作用域重新计算 Assignment。 |
| `POST /api/v1/agents/:agent_id/capabilities/load` | 按 revision 原子加载 Capability。 |
| `POST /api/v1/agents/:agent_id/capabilities/unload` | 按 revision 原子卸载 Capability。 |
| `POST /api/v1/agents/:agent_id/subagents` | 支持独立幂等键、Fork Context、初始输入和创建结果重放。 |
| `POST /api/v1/agents/:agent_id/subagent-messages` | 支持同一 Session 内的单播和投递结果。 |
| `POST /api/v1/agents/:agent_id/subagent-broadcasts` | 由 Server 计算合法目标集合，返回目标顺序和每个目标的投递结果。 |

父子关系必须无环。跨 Task 或跨 Session 的 Agent 通信必须通过明确的权限、目标和审计合同处理。

### 3.4 Session-scoped Runtime（当前有界 Snapshot，持续扩展）

Session 页面不能依赖单个 Agent 才能读取当前 Session 的运行事实。当前 `SES-07` 已提供有界 Session Snapshot；以下集合仍按需要扩展更细的 Session-scoped Route：

- Context Item、TurnGroup、Context Override 和 Projection Decision。
- Run、active Run、Step、Model Attempt 和 Partition。
- Tool Call、Approval、`WAITING_REVIEW` 和 `WAITING_USER`。
- Message、Pending Message、Result 和 Artifact 引用。
- Session 中任意 Agent 产生的流式输出和最终 Assistant Message。
- Session 内的错误、attention 和恢复摘要。

现有 Agent Route 继续作为细粒度读取合同。新增集合 Route 必须支持 `session_id`，并让每条记录带有必要的 Project、Task、Session、Agent 归属字段。

### 3.5 事件、流和缓存作用域

SSE `entity.changed`、`attention.required`、`runtime.notice` 和 `stream.delta` 必须携带适用的 `project_id`、`task_id`、`session_id`、`agent_id`、`run_id`、`step_id` 和 `attempt_id`。

Session 更新只能失效当前 Session 的 Query。它不能要求客户端重新读取整个 Project。流式 delta 必须能定位产生它的 Session、Agent、Run、Step 和 Attempt。

事件必须公开集合或对象的 revision。事件不能替代对象读取，也不能让客户端把事件内容直接当作最终实体事实。

### 3.6 兼容适配与迁移

Project 和 Session Route 已可用。旧 Task/Agent Route 仍作为兼容适配保留，用于旧页面、低频操作和逐 Agent 细节读取：

| 当前合同 | 兼容用途 |
|---|---|
| `TASK-01` | 保留为全局 Task 列表和兼容页面入口。 |
| `TASK-04` | 保留为 Task 范围 Agent 读取；主导航不从它推导 Session。 |
| `AG-01` | 保留为单 Agent detail、Runtime 和 active Run 读取。 |
| `SES-08`、`SES-09` | Session 页面使用的 Agent Tree 和 Subagent 管理合同。 |

兼容适配必须独立封装并在诊断中标记。它不能改变资源模型，也不能把 Agent 暴露成 Project 导航的第四层。

### 3.7 前端页面归属

当前 WebUI 的 Session 工作台使用以下标签页承载运行细节：

| 标签页 | 内容 | 主要合同 |
|---|---|---|
| `Chat` | Message、流式输出、当前 Run 控制和 Composer。 | `CTX-01`、`CORE-06`、`AG-02`、`AG-03`、`AG-04` |
| `Trace` | Run、Step、Call 的执行时间线；自动审核只读，用户输入通过 prompt 回答。 | `SES-07`、`CORE-09`、`CALL-06`、`CALL-07` |
| `Context` | Context Item 摘要、detail、编辑和 revision 冲突。 | `CTX-01`、`CORE-01`、`CTX-02` |
| `Agents` | Root Agent/Subagent Tree、Capability assignment 和 Subagent 创建。 | `SES-08`、`SES-09`、`AG-05` 至 `AG-08` |
| `Runs` | 当前 Session 的 Run 历史。 | `SES-07`、`HIST-*` |
| `Calls` | 当前 Session 的 Call 队列、prompt 回答和取消。 | `SES-07`、`CALL-03`、`CALL-06`、`CALL-07` |

左侧导航只显示 Project、Task、Session 三层。Agent/Subagent 不得出现在左侧树中。Settings 承载全局配置、Model、Capability、Integration、API Reference 和日志；Control Center 承载跨 Session 的 Dashboard、History、Results、Runtime 和低频 Route Console。后续能力可以增加标签页或设置页，但必须保持这条归属链，或者在变更合同中明确新的归属。

## 4. 已采用的后端合同覆盖

当前 facet Catalog 包含 118 条已在 `lens-core/u/tuna@0dba62ff8bfe8e01710860e6fe7af5108ae156f1` 注册的显式 Route。Fastify 派生 `HEAD` 不计入业务能力。

| 领域 | Route 范围 | 数量 | 后端协作重点 |
|---|---|---:|---|
| Health | `H-01` 至 `H-02` | 2 | 进程存活、就绪、instance epoch、状态和 metadata revision。 |
| Runtime Snapshot/SSE | `RT-01` 至 `RT-02` | 2 | Snapshot、订阅、心跳、事件顺序和重同步。 |
| Config | `CFG-01` 至 `CFG-03`、`CORE-15` | 4 | 配置读取、草稿校验、CAS 写入、热加载和结构化选择项。 |
| Capability | `CAP-01`、`CORE-13` 至 `CORE-14` | 3 | Catalog、Assignment detail、Schema 和安全 Adapter 元数据。 |
| Project | `PRJ-01` 至 `PRJ-11` | 11 | Project 归属、Task 列表、创建、名称 CAS、归档、恢复和文件夹选择。 |
| Workspace | `WSP-01` 至 `WSP-05` | 5 | Project-owned Workspace 列表、路径校验、revision CAS、Agent 工作环境和删除约束。 |
| Task | `TASK-01` 至 `TASK-08`、`CORE-24` | 9 | 列表、创建、metadata CAS、Agent、归档、恢复和清理。 |
| Session | `SES-01` 至 `SES-09`、`CORE-30` | 10 | Session 列表、创建、详情、Snapshot、聚合 Message timeline、Agent Tree、归档和恢复。 |
| Agent/Message | `AG-01` 至 `AG-08`、`MSG-01` 至 `MSG-02`、`CORE-10` 至 `CORE-12`、`CORE-25` 至 `CORE-29` | 18 | Agent metadata CAS、消息、PendingMessage 队列、取消、重试、Capability assignment、Subagent 创建、单播和广播。 |
| History | `HIST-01` 至 `HIST-07`、`CORE-02` 至 `CORE-04`、`CORE-09`、`CORE-18` | 12 | Run、Step、Attempt、Partition、Goal、Timeline 和输出快照。 |
| Context | `CTX-01` 至 `CTX-14`、`CORE-01`、`CORE-16` 至 `CORE-17` | 17 | Context、Override、Preview、Projection、Compaction、Fork 和 TurnGroup。 |
| Call/Result/Artifact | `CALL-01` 至 `CALL-07`、`RES-01` 至 `RES-02`、`ART-01`、`CORE-31` 至 `CORE-32` | 12 | Tool Call、审批、结构化输入、Result、Artifact metadata 和 Range。 |
| Batch read | `CORE-05` 至 `CORE-08` | 4 | 有界批量读取、请求顺序、missing IDs 和统一 state revision。 |
| Runtime diagnostics | `CORE-19` 至 `CORE-23`、`CORE-33` 至 `CORE-35` | 8 | 只读运行摘要、存储统计、结构化日志、AgentOps、OpenAPI、Prometheus metrics 和 HTTP traces。 |
| Maintenance | `MAINT-01` | 1 | 显式执行一次维护周期；已注册并要求 `{confirm:true}`。 |

后端每次增加或修改 Route 时，必须同步以下内容：

1. Route ID、HTTP 方法、路径和注册表。
2. Request、Response、Schema、Envelope 和状态码。
3. Error code、`retryable`、`details` 和 correlation ID 语义。
4. 身份、Pair、Project、Task、Session、Agent 权限范围。
5. revision、CAS、幂等和网络不确定处理。
6. SSE 事件、Snapshot、Query 失效和重连行为。
7. 数据库迁移、回滚策略、并发不变量和清理策略。
8. Server 测试、facet 合同快照、API client 测试和动态验证记录。

## 5. HTTP、数据和安全合同

### 5.1 传输和身份

- WebUI 使用 Vite proxy 或生产同源 reverse proxy 访问 `/health`、`/api/v1` 和 SSE。
- GUI/TUI 使用配置的 `baseUrl`，并按 scheme 校验证书链。
- WebUI 发送 `X-Lens-Client-Kind: browser` 和 `X-Lens-Browser-Fingerprint`。
- GUI/TUI 发送 `X-Lens-Client-Kind: native`、`X-Lens-Client-Mac` 和 `X-Lens-Hardware-Id`。
- PairGate 当前显示人工配对状态。未来 Pair API 需求进入第 8 节的候选登记。
- 普通 JSON 使用 `SuccessEnvelope<T>` 和 `ErrorEnvelope`。客户端保留 `httpStatus`、`code`、`retryable`、`details` 和 `correlationId`。
- 非 JSON、解析失败、网络断开和流开始后的错误必须映射为可诊断的 `LensApiError`。

### 5.2 Schema 和响应数据

- Params、Query、Body 顶层 object 使用 `additionalProperties:false`。
- Server 负责最终校验。客户端可以提前拒绝明显无效输入，但不能猜测或放宽 Server Schema。
- ID、Identifier、ModelRef、Text、Digest、Revision、时间和 body limit 遵守 `frontend-api-requirements.md` 第 2.5 节。
- Secret、Provider key、Pair 文件正文、SQLite 路径、Artifact 根路径和完整本地路径不能进入普通 UI 响应或日志。
- Runtime diagnostics 使用有界摘要。详细日志、Prompt、Provider 请求和配置 secret 必须按权限和脱敏规则返回。

### 5.3 Revision、幂等和分页

- 所有可竞争写操作返回对象 revision 或 collection revision。
- `expected_revision`、`expected_context_revision` 和 `expected_file_digest` 失败时返回可区分的 409 错误。
- Message、Direct Call、Subagent 创建、单播和广播使用持久化 Idempotency-Key replay 记录。
- Replay 必须绑定已验证客户端、Idempotency-Key 和 request digest。相同请求返回相同结果，冲突请求返回冲突错误。
- `Page<T>.cursor` 是不透明值。客户端不解析、修改或跨 Route 复用。
- Batch Route 接受 1 至 1,000 个唯一 ID，返回请求顺序、`missing_ids` 和同一只读事务的 `state_revision`。
- 需要全量历史时，后端提供 Batch 或聚合 Route。前端不得通过无限 N+1 请求代替后端聚合。

### 5.4 Artifact

- Artifact 正文通过受控 GET Route 读取。
- GET 必须正确表达 `200`、`206`、`404` 和 `416`。
- 响应至少支持 ETag、长度、媒体类型、Range 能力和单 Range 请求。
- 后端不能把本地 Artifact 路径作为前端下载合同。
- Artifact GC、引用检查、并发替换和下载完整性必须有服务端测试与运行验证。

## 6. SSE、Snapshot 和运行时事实

### 6.1 建连顺序

客户端和 Server 必须遵守以下顺序：

```text
health/live
  -> health/ready
  -> GET /api/v1/events
  -> subscription.ready
  -> GET /api/v1/snapshot
```

SSE 不依赖 replay。`Last-Event-ID` 可以校验，但不能让客户端假定 Server 能补发丢失事件。

### 6.2 重同步

出现以下任一情况时，客户端必须关闭旧订阅并重新握手：

- SSE 断开。
- sequence gap 或 buffer overflow。
- `instance_epoch` 变化。
- state 或 metadata revision 异常前进。
- Snapshot digest 变化。
- 收到 `snapshot_required`。
- Pair 被撤销或身份状态变化。

后端必须让 Snapshot、实体 Route 和事件的 revision 语义一致。前端以 Snapshot 和 Route 响应作为实体事实源。

### 6.3 流式输出

`stream.delta` 必须能定位 `session_id`、`agent_id`、`run_id`、`step_id` 和 `attempt_id`。客户端按 Step/Attempt 分区保存有界临时 buffer，并按 `stream_sequence` 去重和排序。

后端必须区分以下三种状态：

1. SSE 中的临时 delta。
2. `ModelAttempt` 中的 `incomplete` partial output。
3. 已提交的 Assistant Message 或最终 Result。

只有 Server 明确持久化 `last_persisted_stream_sequence` 时，客户端才能使用它作为恢复游标。客户端不能从文本长度猜测序号。

## 7. 后端领域协作清单

### 7.1 Config、Model、Role、Policy 和 Adapter

- `CFG-01` 和 `CFG-03` 必须支持配置读取、内存校验、文件 digest CAS、热加载状态和 `pending_restart`；`CFG-03` 在同一个 PUT 中完成校验和写入。
- `CORE-15` 必须返回可提交的 Model、Role、Policy、Reasoning Effort、Fallback 和 Profile 选择项。
- Config Options 必须区分逻辑 `model_reference` 与 Provider 内部 ID。
- Config 响应不得返回 Provider key、secret、完整 system prompt 或未经限制的 Provider wire 数据。
- Capability、Adapter、Strategy、Policy 和 Conformance Test 的合同变化必须同步 `contracts-types`、权限、错误和验收测试。
- Policy 由 Server 执行。前端展示状态、revision、决策和错误，但不复制 Policy Runtime。
- 未来的 Mode、Policy preset、provider routing 和 Agent 配置编辑需求统一登记在第 8 节。

### 7.2 Context、Message、Run 和 Call

- Context mutation 使用 context revision CAS，并在同一事务中更新 Context Item、Override、TurnGroup 或 Projection 状态。
- Compaction、Fork、Run cancel 和 retry 必须公开终态、错误、关联对象和可重试语义。
- `operation_id` 的谱系含义必须与真正的后台操作 ID 区分。若后续提供操作查询或取消，必须新增独立合同。
- Approval、structured user input、Call decision 和 Call cancel 必须提供状态、revision、允许动作和审计结果。
- Run/Step/Attempt/Call 读取必须返回稳定关联，方便 Session Inspector 展示完整生命周期。
- Result、Message、Context 和 Call 批量读取必须支持有界并发和部分缺失。

### 7.3 Runtime、Recovery、Maintenance 和日志

- `CORE-19` 至 `CORE-23`、`CORE-33` 至 `CORE-35` 返回有界、安全、可分页的运行摘要、日志、OpenAPI、Prometheus metrics 和 HTTP trace 记录。
- Runtime diagnostics 必须包含 instance epoch、revision、digest、readiness blocker、pending restart 和 access contract。
- Storage diagnostics 可以返回统计，不返回 SQLite 或 Artifact 本地路径。
- Recovery、Worker、Provider Attempt、Direct Call 和 Server 中断必须保留 `outcome_unknown` 等状态的来源和时间。
- `MAINT-01` 已采用为一次显式维护周期。它支持确认、并发跳过、审计和不含敏感路径的结果。
- 后续的 Recovery、shutdown、定时器、GC、备份、恢复和运维控制均可新增，但每项都需要独立权限、确认、错误、审计和测试合同。

## 8. 后续候选需求登记

本节登记尚未形成当前 Route 合同、但可以进入后续产品和后端计划的需求。下表各项状态均为“候选”，不代表已经承诺或实现。候选项不是永久排除项。进入实现前，必须补充 API、Schema、错误、权限、迁移、事件、测试和前端验收，并在 [requirements-traceability.md](./requirements-traceability.md) 增加证据链接。

| 编号 | 候选需求 | 后端需要提供 |
|---|---|---|
| FUT-01 | Pair 生命周期管理 | Pair 列表、验证、撤销、标签、审计、并发修改和热加载 API。 |
| FUT-02 | 通用后台操作 | Operation 创建、状态、进度、结果、取消、超时、恢复和幂等合同。 |
| FUT-03 | Recovery 与进程控制 | Recovery 状态、重试、shutdown、定时器和 Worker 控制的权限与审计 API。 |
| FUT-04 | Task、Session、Agent 元数据编辑 | Rename、描述、标签、归档策略、显示顺序和 revision CAS。 |
| FUT-05 | 派生运行视图 | Executive Snapshot、Agent IR、Prepared Model Attempt、Cache Plan 和 AgentOps 的有界读取或操作 API。 |
| FUT-06 | Artifact 下载会话扩展 | 条件读取、multipart Range、下载会话和文件名合同；`CORE-31`/`CORE-32` 已提供当前安全 Artifact metadata。 |
| FUT-07 | Adapter、Plugin 和 Registry 生命周期 | 安装、更新、启用、禁用、版本兼容、Conformance Test、权限和回滚 API。 |
| FUT-08 | Policy Runtime 控制 | Policy 版本、规则、模拟、回放、人工覆盖、审批和策略审计 API。 |
| FUT-09 | Model、Mode 和 Provider Routing | Session/Agent 级模型切换、Mode、Policy preset、路由、Fallback、Provider 健康和成本摘要。 |
| FUT-10 | Project 文件与能力管理 | Project 文件索引、搜索、变更、权限、Project-scoped Capability 和版本化操作。 |
| FUT-11 | Session 协作与权限 | 多用户、角色、共享 Session、邀请、锁、评论、协作事件和审计。 |
| FUT-12 | 历史搜索、导出和删除 | 跨 Project/Task/Session 搜索、导出、保留策略、用户删除和合规审计。 |
| FUT-13 | API 版本与兼容窗口 | `contract_version`、版本协商、迁移提示、弃用通知和兼容期验证。 |
| FUT-14 | 浏览器跨源与部署能力 | CORS、OPTIONS、反向代理、TLS、证书轮换、LAN 暴露策略和部署诊断。 |
| FUT-15 | GUI/TUI 平台能力 | Native identity、keyring、系统通知、托盘、更新器、离线队列和平台后台 SSE。 |
| FUT-16 | 性能和大规模 Session | 增量 Snapshot、分页索引、事件分区、流压缩、并发上限、负载指标和 backpressure。 |

### 8.1 FUT-01 候选交互：系统配对询问框

未来可以在检测到未知客户端时显示操作系统询问框，让用户直接批准或拒绝设备白名单申请。同一 `client_id` 只能存在一个待处理询问。客户端轮询不得重复弹出询问框。

批准动作复用当前 Pair 事实源：把 `config/pair.json` 中对应记录的 `isVerified` 改为 `true`，再通过现有热加载应用结果。拒绝或关闭询问框时保持 `false`。询问框不得允许未配对客户端自行批准。

当前人工编辑 `config/pair.json` 的方案必须保留。服务器、SSH、headless 和没有桌面会话的部署继续使用该方案；配对流程不得依赖系统询问框才能完成。该询问框的进程归属、跨平台实现和调用接口尚未确定，进入正式设计时再定义。本候选方向本身不要求新增 Pair HTTP API，也不改变“设备白名单，不是强身份认证”的定义。

候选需求进入实现时，必须创建唯一需求 ID。需求 ID 必须出现在 Route Catalog、`contracts-types` metadata、Server 测试、客户端适配和页面验收中。

## 9. 后端实现交付要求

每个后端协作需求必须交付以下内容：

1. 资源模型和归属字段。
2. HTTP 方法、路径、Request Schema 和 Response Schema。
3. 成功状态码、错误码、`retryable` 和 `details`。
4. 身份、权限、Pair、Project、Task、Session 和 Agent 作用域。
5. revision、CAS、幂等、事务边界和并发冲突行为。
6. SQLite migration、数据回滚或兼容读取策略。
7. SSE event、Snapshot、Query invalidation 和断线重同步规则。
8. 脱敏字段、日志字段、审计记录和本地路径保护。
9. Store、Runtime、Worker、Provider 和文件系统的单元测试或集成测试。
10. facet 的合同快照、类型、API client、domain 和页面验收更新。
11. Windows/Linux 运行验证。涉及 Provider、TLS、真实浏览器、长时间 SSE、GUI 或 TUI 时，补充对应验证记录。

后端修改已注册 Route 时，必须先更新合同和 migration，再更新前端适配。后端尚未提供正式 Route 时，前端可以实现标记为 required 或 compatibility 的界面，但不能伪造成功响应。

## 10. 验收标准

- [ ] 用户可以进入 Project，展开 Task，并选择 Session。
- [ ] 左侧导航不显示 Agent 或 Subagent。
- [ ] 选择 Session 后，Transcript 能展示 Message、流、Run、Step、Call、审批和输入请求。
- [ ] Session Inspector 能读取和管理 Agent Tree、Context、Runs、Calls、Results 和 Runtime。
- [ ] Project、Task、Session、Agent、Run、Step、Call、Context、Result 和 Artifact 的归属字段一致。
- [ ] Session 级事件只失效相关 Query，不触发整个 Project 的无界刷新。
- [ ] SSE 先订阅再读取 Snapshot。断线、gap、epoch、digest 和 `snapshot_required` 会触发完整重同步。
- [ ] 网络不确定的写请求使用持久化 Idempotency-Key，revision 冲突不会静默覆盖。
- [ ] 所有 118 条已注册 Route 有页面入口或受控 Route Console。`MAINT-01` 要求用户确认并明确展示成功、跳过或错误结果。
- [ ] 后续候选需求可以通过唯一需求 ID、合同、迁移和验收进入实现，不需要修改产品资源模型。
- [ ] 未完成真实服务、Provider、TLS、平台或性能验证的结论保持“待运行验证”。

## 11. 当前证据和待运行验证

当前代码能够证明以下合同快照：

- `packages/api-client/src/routes.ts` 注册 `PRJ-01..PRJ-11`、`WSP-01..WSP-05` 和 `SES-01..SES-09`。
- `packages/contracts-types/src/metadata.ts` 记录 118 条显式 Route、0 条 required Route、109 个错误码、来源 commit 和合同 digest。
- `scripts/contracts-sync.mjs` 使用 AST 检查相邻 Core checkout 与 Facet Catalog/错误码快照的一致性。
- `packages/contracts-types/src/index.ts:40-67` 定义 Project、Workspace、ProjectDetail 和 Task 的归属字段。
- `packages/contracts-types/src/index.ts:174-269` 定义 Session、SessionDetail、SessionSnapshot、SessionCreateResponse 和 SessionAgentCreateResponse。

独立 Project、Session collection、Session-scoped Agent 和有界 Session Snapshot 已进入当前客户端合同；真实 HTTP/SSE、Pair、Config CAS、Provider、Artifact Range、长时间重连、高频流式负载、平台能力和候选需求仍按实际验证结果更新。

相关当前规范：

- [frontend-api-requirements.md](./frontend-api-requirements.md)
- [frontend-tech-stack.md](./frontend-tech-stack.md)
- [webui-implementation.md](./webui-implementation.md)
- [session-hierarchy-requirements.md](./session-hierarchy-requirements.md)
