# lens-facet 前端技术栈与架构基线

> 状态：当前架构；WebUI 已实现，Tauri GUI 和 Ink TUI 待实现
>
> 日期：2026-08-11
>
> 范围：`lens-facet` 的 WebUI、GUI 和 TUI，以及三端共享的 TypeScript 层。
>
> 本文定义 facet 的三端目标架构。WebUI 当前实现与验证状态见 [webui-implementation.md](./webui-implementation.md)；GUI/TUI、平台和真实后端运行行为仍不能由本文单独证明。
>
> 治理说明：本文于 2026-08-15 从日期快照 `docs/2026-8-13-01/frontend-tech-stack.md` 原样提升为 `docs/architecture/` 当前规范，用于修复 `docs/README.md` 指向不存在目录的问题。内容未做实质性改写；`docs/2026-8-13-01/` 中的原快照按生命周期规则保留，不代表当前规范。

## 1. 设计结论

`lens-facet` 采用一个 pnpm workspace，其中的包共享 TypeScript 合同、HTTP/SSE 客户端和领域状态逻辑。WebUI 和 GUI 共享 React 页面层。TUI 共享 API 和领域层，但使用 Ink 渲染。

| 层 | 选择 | 状态 |
|---|---|---|
| 语言与模块 | TypeScript、ESM、NodeNext | 设计选择 |
| Node 运行时 | Node `>=24.0.0` | 与 `lens-core` 当前工程基线对齐 |
| 包管理 | `pnpm@11.16.0`、pnpm workspace | 设计选择 |
| WebUI | React 19、Vite、PWA | 已实现 |
| WebUI/GUI 组件层 | Mantine 9、Lucide | WebUI 已实现；GUI 待实现 |
| GUI | Tauri 2、React、Rust 薄壳 | 设计选择 |
| TUI | Ink 5、Node | 设计选择 |
| Server state | TanStack Query | 设计选择 |
| UI 与流式状态 | Zustand、`useSyncExternalStore`、`FrameScheduler` | 设计选择 |
| 共享类型 | `packages/contracts-types` 类型快照 | 设计选择 |
| HTTP/SSE | `fetch`、`ReadableStream`、`AbortController` | 设计选择 |
| 测试 | Vitest、React Testing Library、Playwright | 待建立 |
| 构建 | Vite、tsup、`tsc`、Tauri CLI | 待建立 |

### 1.1 选择理由

1. React 与 Ink 使用同一组件模型。三端可以共享 hooks、domain store 和 API client。
2. Tauri 2 提供桌面和 Android 壳。Rust 只处理系统能力，不承载业务状态机。
3. TanStack Query 适合缓存对象和分页结果。Zustand 适合连接状态、UI 状态和高频流式文本。
4. `fetch` 可以在三个端发送 `X-Lens-*` 请求头。浏览器 `EventSource` 不能满足该要求，因此 SSE 客户端不使用 `EventSource`。
5. 独立的 `contracts-types` 避免 facet 在运行时导入 `lens-core` 源码。类型快照仍需记录来源 commit 和 digest。
6. Mantine 提供可访问的 React 基础控件。`packages/ui-core/src/theme.tsx` 是唯一的主题定义点：它用 `createTheme` 声明 Facet 的颜色、间距、字体、圆角与组件默认值，并选择深浅色。Facet CSS 只消费 Mantine 的 `--mantine-*` 变量，不建立平行 token 集合。Lucide 继续提供命令图标。具体边界见 [WebUI 组件系统决策](./ui-component-system-decision.md)。

## 2. 证据边界

本设计使用以下输入：

- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\2026-8-11-01\frontend-http-api-contract.md`：HTTP、SSE、身份、分页、错误、Artifact 和前端同步建议。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\2026-8-10-01\architecture-report.md`：当前代码、工程文件、测试和平台验证边界的静态审计。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\2026-8-8-01\lens-core 前端技术栈与架构设计.md`：React、Tauri、Ink 和共享 project 的历史设计快照。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\architecture\harness-level2-architecture.md`：当前行为、不变量和 `A1-A12` 验收范围。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\CONTEXT.md`：`Canonical State`、派生视图和进程内 preparation 的术语边界。

`frontend-http-api-contract.md` 声明其未启动 Server、未安装依赖、未构建和未运行测试。该文档中的运行时结论必须继续标记为“待运行验证”。`lens-core 前端技术栈与架构设计.md` 明确声明它是 2026-08-07 的历史设计快照。它用于解释设计来源，不覆盖当前 facet 设计或 `lens-core` 当前架构。

`architecture-report.md` 的静态基线显示：`lens-core` 使用 TypeScript/ESM、Node `>=24.0.0`、`pnpm@11.16.0`、Fastify、TypeBox/Ajv、SQLite、Vitest，并在 Node 24 的 Windows/Linux CI 上运行门禁。该报告没有发现前端代码、通用 CLI 命令树或消息队列 Consumer。

当前 facet 已实现 WebUI、project 配置、合同快照、统一客户端、领域状态、测试和构建脚本。GUI、TUI、平台原生 Port 和生产 reverse proxy 仍是待实现设计。当前实现状态见 [WebUI 当前实现合同](./webui-implementation.md)。

## 3. 目标与演进范围

### 3.1 目标

- 用一套 TypeScript 基础支持 WebUI、GUI 和 TUI。
- 让 UI 只通过 `packages/api-client` 访问 `lens-core`。
- 让已提交对象和分页 Route作为状态事实来源。
- 让 SSE 只承担事件通知、时序和流式增量。
- 让 WebUI 和 GUI 共享页面与交互组件。
- 让 TUI 共享领域状态和 API 协议，但不引入 DOM 依赖。
- 为 Windows/Linux 建立首发实现基线，为 Android 和 macOS 保留清晰的后续验证入口。

### 3.2 当前职责与演进范围

- facet 通过合同、HTTP/SSE 和本地能力 Port 使用 `lens-core`。`lens-core` 继续拥有 Store、Runtime、SQLite 和 Provider 业务实现。
- UI 通过已定义的客户端和本地能力边界访问数据。SQLite、Pair 文件、Artifact 路径和 Provider secret 的访问方式由后端协作合同定义。
- `waste/`、日期快照和历史设计不作为当前 API 合同来源。新的后端能力必须进入当前架构文档和合同快照。
- 240fps、原生 GPU、Android、macOS、PWA 和其他平台能力保留为可评估的演进项。平台证据不足时标记为“待运行验证”。
- Project 和 Session 已采用当前后端资源合同；操作控制、Recovery、派生视图、Plugin、Policy Runtime 和平台能力统一登记在 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md)。

## 4. Project 结构

```text
lens-facet/
├── package.json
├── pnpm-project.yaml
├── tsconfig.base.json
├── apps/
│   ├── webui/                       # React + Vite + PWA
│   ├── gui/                         # React + Tauri 2
│   │   ├── src/                     # 复用 ui-core 的 React 页面
│   │   └── src-tauri/               # Rust 薄壳
│   └── tui/                         # Ink 命令行界面
├── packages/
│   ├── contracts-types/             # lens-core wire 类型快照
│   ├── api-client/                  # HTTP、SSE、身份、错误、分页、幂等
│   ├── domain/                      # 领域模型、Query key、Zustand store、流式 buffer
│   └── ui-core/                     # WebUI/GUI 共用 React 组件和 hooks
├── scripts/
│   ├── contracts-sync.mjs           # 生成并校验合同快照
│   └── platform-smoke.mjs           # 平台健康检查和 SSE 握手
└── docs/
```

依赖方向必须保持单向：

```mermaid
flowchart TD
    CT["contracts-types"] --> AC["api-client"]
    CT --> DM["domain"]
    AC --> DM
    DM --> UC["ui-core"]
    CT --> UC
    UC --> WEB["apps/webui"]
    UC --> GUI["apps/gui"]
    DM --> TUI["apps/tui"]
    AC --> TUI
    GUI --> RUST["apps/gui/src-tauri"]
    WEB --> CORE["lens-core HTTP/SSE"]
    GUI --> CORE
    TUI --> CORE
```

| 包 | 允许职责 | 禁止职责 |
|---|---|---|
| `contracts-types` | 保存 wire 类型、错误码、事件类型和来源 metadata | 网络、文件写入、UI、运行时状态 |
| `api-client` | 构造请求、身份 Header、Envelope、错误归一化、分页、SSE 和取消 | React、Ink、Zustand、业务页面 |
| `domain` | 保存实体模型、Query key、Zustand store、流式 buffer、同步状态机 | DOM、Ink 组件、直接 `fetch` |
| `ui-core` | Web/GUI 共用 React 组件、hooks、页面骨架和访问性行为 | Tauri command、Node 文件系统、TUI 渲染 |
| `apps/webui` | 浏览器身份、路由、PWA、同源代理配置 | 直接绕过 `api-client` 访问 HTTP |
| `apps/gui` | Tauri 菜单、托盘、通知、更新和平台桥接 | 把业务状态机移入 Rust |
| `apps/tui` | 命令路由、Ink 渲染、终端输入输出 | 引入 `ui-core` 或 DOM 依赖 |
| `src-tauri` | 系统标识、keyring、更新器和原生通知 | SQLite、Provider、Agent、Call 或 Policy |

project 不使用循环依赖。新增依赖前必须说明它属于哪一层，并检查依赖图。

## 5. `contracts-types` 同步策略

`lens-core` 当前不是可直接导入的前端 SDK。facet 不在生产 bundle 中依赖 `lens-core` 源码。

`contracts-types` 保存一份生成的类型快照。快照必须记录：

- `source_repository`：`LensAgent/lens-core`。
- `source_commit`：生成时使用的 commit。
- `source_digest`：合同输入的 digest。
- `generated_at`：生成时间。
- `contract_version`：facet 识别的合同版本。

`contracts-sync.mjs` 可以读取指定的 lens-core checkout，生成 `contracts-types`，并报告 wire 类型、错误码和事件类型差异。正常构建不访问网络。CI 必须在合同更新时显式运行同步检查。

API response 中没有 HTTP response Schema 的嵌套字段必须保留为 `unknown`。前端在边界层解析最小必要字段。前端不得根据历史报告补充不存在的字段。

## 6. HTTP Client 设计

### 6.1 传输层

`HttpTransport` 使用 `fetch` 和 `AbortController`。每个请求接受 `AbortSignal`。调用方取消请求时，客户端停止等待，但不得把它解释为 Server 已取消 Store、Compaction 或 Worker 操作。

普通 JSON 请求使用 `Content-Type: application/json`。普通 JSON 响应必须解析为：

```ts
interface SuccessEnvelope<T> {
  data: T;
  correlation_id: string;
}

interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    details: Record<string, unknown>;
  };
  correlation_id: string;
}
```

`api-client` 必须能处理非 Envelope 响应。404、405、网络断开、解析失败和流开始后的错误统一为 `LensApiError`，但保留 `httpStatus`、`code`、`retryable`、`details` 和 `correlationId`。

### 6.2 Base URL、浏览器代理和 TLS

- WebUI 开发环境使用 Vite proxy，把同源 `/api/v1`、`/health` 和 SSE 路径转发到 `lens-core`。
- WebUI 生产环境使用同源 reverse proxy。浏览器不得依赖直接跨源访问，因为当前 Server 没有 CORS 和 OPTIONS 合同。
- **WebUI 使用基于路径的 URL（`/p/:projectId/t/:taskId/s/:sessionId`），因此生产环境的静态服务或 reverse proxy 必须为未命中静态文件的路径回落到 `index.html`。** 缺少该回落时首页正常、深链接返回 404。Vite 的 `dev` 与 `preview` 已自带该回落，生产部署必须显式配置。路由实现见 `apps/webui/src/location.ts`。
- GUI/TUI 可以直接访问配置的 `baseUrl`。
- `baseUrl` 变化时，客户端重新执行 health、身份和 SSE 握手。
- TLS 启用时，客户端默认校验证书链，不提供“跳过证书校验”开关。
- 客户端不得把 HTTP 自动降级为 HTTPS，也不得把 HTTPS 自动降级为 HTTP。实际 scheme 必须与用户配置一致。

### 6.3 客户端身份

`api-client` 不生成登录 Session。它实现两种身份 Provider：

| 端 | Header | 存储策略 |
|---|---|---|
| WebUI | `X-Lens-Client-Kind: browser`、`X-Lens-Browser-Fingerprint` | 指纹由稳定浏览器运行时特征确定性计算，不使用随机 UUID 或 localStorage 生成 identity。指纹不是 secret。 |
| GUI/TUI | `X-Lens-Client-Kind: native`、`X-Lens-Client-Mac`、`X-Lens-Hardware-Id` | `hardware_id` 优先进入系统 keyring。MAC 只存在于请求内存，不写日志、不落盘。 |

`computeClientId()` 按 `lens-core` 的客户端合同计算本地摘要，用于 PairGate 展示。UI 必须使用“设备白名单”措辞，不得把 pair 白名单描述为强身份认证。

Pair 管理不使用 HTTP API。未知客户端由 `lens-core` 写入 `config/pair.json`，返回 `403 CLIENT_UNVERIFIED`。用户必须手工把对应记录的 `isVerified` 改为 `true`。PairGate 只负责显示等待状态、有限退避轮询和打开本地文件的入口。后台轮询不得离开可见的 PairGate；认证后的事件订阅确认客户端已获批准后，前端才进入后续同步状态。WebUI 不读取 Pair 文件。GUI/TUI 可以使用 Tauri 或系统编辑器打开文件。

### 6.4 幂等、CAS 和分页

- 只有 `POST /api/v1/agents/:agent_id/messages` 和 `POST /api/v1/calls` 必须发送 `Idempotency-Key`。
- 一次用户动作只生成一个 key。网络不确定时复用同一个 key 和完全相同的请求正文。
- 其他写操作优先读取对象状态和 `revision`，不得盲目重放。
- `expected_revision`、`expected_context_revision` 和 `expected_file_digest` 是 CAS 条件。409 之后重新读取并要求用户确认，不自动覆盖。
- `Page<T>` 的 `cursor` 是不透明值。客户端不解析、重写或跨 Route 复用 cursor。
- `PAGE_REVISION_CONFLICT` 时清空当前页，重新读取第一页。
- `PAGE_CURSOR_INVALID` 时丢弃 cursor，重新读取第一页。
- 读取列表使用 TanStack Query。Query key 必须包含 Route、过滤条件和身份作用域。

### 6.5 API 差异适配

当前 HTTP 审计记录以下差异。`api-client` 必须封装差异，UI 不得依赖差异细节：

| 差异 | 客户端规则 |
|---|---|
| 代码生成 `/api/v1/context/:context_item_id` 读取路径，但 Server 没有 GET Route | 不直接请求该路径。使用 `GET /api/v1/agents/:agent_id/context` 定位 ContextItem，或等待 core 增加明确的读取 Route。 |
| Fastify 派生 `HEAD /api/v1/events` 可能与 `reply.hijack()` 冲突 | SSE 只使用 GET。客户端不调用该 HEAD。 |
| Artifact HEAD 会创建 read stream，真实 I/O 行为未验证 | 下载只使用 GET。需要 metadata 时读取对象或发起受控 GET。 |
| 普通 JSON 没有 HTTP 缓存 Header | 使用 TanStack Query 应用缓存，不把 HTTP cache 当业务缓存。 |
| Artifact 没有条件 GET 合同 | 可以按 ETag 做本地内容标记，但不能依赖 `304` 或 `If-None-Match`。 |

### 6.6 同步操作、对象创建和本地维护边界

- `POST /api/v1/agents/:agent_id/context/compact` 是同步 HTTP 操作。客户端等待最终响应或错误。
- `operation_id` 当前表示 Compaction 的谱系。它是否扩展为通用后台任务 ID，记录在 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md) 的后续候选需求中。
- 采用的 compact fork 也必须遵守对应的同步合同。`AbortController.abort()` 只能停止客户端等待，不能表示 Server 已取消操作。
- Task 和 Agent 当前通过既有 Route 创建、归档、恢复和清理。Fork 和 Config 选择可以产生新 Agent。Rename、元数据编辑和其他生命周期操作登记在后端协作需求总表。
- `MaintenanceController` 当前负责 Recovery、shutdown、定时器和维护周期的进程边界。`TASK-08` 是现有单 Task 清理操作。手动执行一次 purge/GC 周期使用 [frontend-api-requirements.md](./frontend-api-requirements.md) 第 9.4 节的 `MAINT-01` 目标合同。后续维护控制进入统一后端需求总表。
- Tauri/TUI 只使用当前定义的本地能力，例如打开 Pair 或 Config 文件。它们不根据内部方法名猜测 HTTP Route 或 shell 维护命令。
- Executive Snapshot、Agent IR、Prepared Model Attempt、Cache Plan 和 AgentOps 当前属于内核派生视图、preparation 或诊断。它们的直接页面和 API 作为后续候选需求登记。
- Result 的 `artifact_ids` 当前用于定位 Artifact。客户端从 Artifact GET 响应头读取长度、媒体类型、ETag 和 Range 信息。独立 metadata API 作为后续候选需求登记。

## 7. SSE 与同步状态机

### 7.1 握手顺序

客户端必须按以下顺序建立同步态：

```mermaid
sequenceDiagram
    participant F as "Facet client"
    participant H as "Health routes"
    participant E as "SSE /api/v1/events"
    participant S as "Snapshot /api/v1/snapshot"
    participant Q as "Query cache and domain store"
    F->>H: "GET /health/live"
    H-->>F: "live"
    F->>H: "GET /health/ready"
    H-->>F: "ready or blocker"
    F->>E: "GET /api/v1/events + identity headers"
    E-->>F: "subscription.ready, sequence=1"
    F->>S: "GET /api/v1/snapshot"
    S-->>Q: "committed state and revisions"
    E-->>Q: "entity.changed, stream.delta, attention.required"
    Q-->>F: "synchronized UI state"
```

客户端必须在收到 `subscription.ready` 后读取 Snapshot。客户端不得先读取 Snapshot 再订阅 SSE，因为中间提交可能丢失。

### 7.2 事件处理

| 事件 | 处理方式 |
|---|---|
| `subscription.ready` | 记录 `instance_epoch`、`subscription_id` 和 `sequence`，然后读取 Snapshot。 |
| `entity.changed` | 使用 `changes[].read_route` 失效对应 Query。没有注册 GET 的路径使用已定义的替代读取 Route。 |
| `stream.delta` | 写入按 `step_id`/`attempt_id` 分区的 ring buffer。不推进业务 revision。 |
| `attention.required` | 更新 UI 提醒、Tauri 系统通知或 TUI 提示。实体状态仍通过 Route 读取。 |
| `runtime.notice` | 处理 heartbeat、`snapshot_required`、digest 变化和连接诊断。 |

SSE 不是事件日志。`Last-Event-ID` 不触发 replay。断线、sequence gap、`instance_epoch` 变化、revision 异常前进、digest 变化或 `snapshot_required` 都必须触发完整握手。

完整握手包括：关闭旧客户端、指数退避并重新连接、等待新的 `subscription.ready`、读取 Snapshot、清理分页缓存、再消费后续事件。重连退避上限为设计值 30 秒，具体参数必须由测试固定。

### 7.3 状态所有权

| 状态 | 所有者 | 更新来源 |
|---|---|---|
| Task、Agent、Run、Step、Call、Result、Context、Config | TanStack Query | Snapshot、对象 Route、分页 Route、mutation 响应和 `entity.changed` 失效 |
| 连接、Pair、SSE sequence、digest | `domain` Zustand store | health、SSE handshake、`runtime.notice` 和 API 错误 |
| `stream.delta` 文本和 thinking 增量 | `domain` ring buffer | SSE。只在需要显示的范围内提交给 React |
| 当前页面、筛选、弹窗、键盘焦点 | UI Zustand store | 用户输入和端层事件 |
| 领域事实 | `lens-core` SQLite | facet 只读或通过 API mutation 改变 |

SSE 事件不直接覆盖服务器实体。UI 必须以 Snapshot 或明确的对象/分页 Route 响应作为实体事实来源。

## 8. 渲染和性能策略

### 8.1 数据轨

WebUI 和 GUI 的 API/SSE 更新使用数据轨。`FrameScheduler` 接收 ring buffer 和 Query invalidation，按显示帧最多提交一次 React 更新。`useSyncExternalStore` 负责订阅外部状态，React 不负责处理每一个 SSE frame。

60fps 是数据轨的预算目标，不是已经验证的保证。单帧预算为 16.67ms。API 解析、状态合并和 React 提交必须通过基准测试分别记录耗时。

TUI 使用 16.67ms 采样节奏和最小 cell diff。Ink 全树协调超过预算时，允许在 `apps/tui` 增加可插拔 raw stdout renderer。该 renderer 不得复制 domain 或 api-client。

### 8.2 合成轨

GUI 动画和滚动不应经过 React 数据提交。优先使用：

- CSS `transform` 和 `opacity`。
- Web Animations API。
- 原生滚动和虚拟列表。
- 独立 `requestAnimationFrame` 的 canvas 绘制。

动画每帧不得修改 `top`、`left`、`width` 或 `height`。canvas 像素数据不得通过 React state 传递。高刷设备可以达到 120Hz 或 240Hz。跨平台 240fps 作为性能候选目标，必须以平台测量结果验收。

Tauri 原生 `wgpu` 表面属于后续原型和性能候选。进入实现评审前，需要有确认的用户场景、WebView 对比数据和 Tauri 多窗口或原生表面原型。

### 8.3 页面边界

WebUI 使用持久 Project -> Task -> Session rail 和 Harness-first 对话工作台。首屏是 New Task 或当前 Session 的对话，Run/Step/Call/审批/错误状态进入对话时间线，Session runtime、Context、Agents/Subagents、Runs 和 Calls 由 Session 顶部标签页提供；Files 由 Project 入口提供。完整领域页面按 API 边界划分并进入二级 Control Center，模型、能力、集成和日志进入 Settings。Executive Snapshot、Agent IR、Prepared Model Attempt、Cache Plan 和 AgentOps 当前使用已有的有界读取合同，独立页面或操作进入后端协作需求总表。

- Dashboard：health、ready、Snapshot 摘要和 attention。
- Tasks：Task 列表、详情、创建、CORE-24 标题 CAS 编辑、归档、恢复和清理。
- Agent：创建、CORE-25 metadata CAS 编辑、消息、CORE-26..CORE-29 PendingMessage 队列、Run/Step 时间线、Context、Capability 和 Agent 树。
- Calls：`WAITING_USER`、`WAITING_REVIEW` 和执行结果。
- History：Run、Step、ModelAttempt、Partition 和 Call 分页。
- Context：可见性、重排、Override、Preview、Compaction 和 Fork。
- Results：Result detail、批量读取、Context include、CORE-31/CORE-32 Artifact metadata 和 Artifact GET/Range。
- Runtime：连接事实、CORE-19 至 CORE-23/CORE-33 至 CORE-35 有界诊断、attention 队列和 MAINT-01 显式维护周期。
- APIs：116 条目标 Route reference（115 条已注册 + MAINT-01 required）和按领域的 Route Console。
- Config：validate、CAS 更新、热加载和 `pending_restart`。
- Pair：设备白名单状态、`client_id`、人工重新验证和连接诊断。Pair 管理 API 作为后续候选需求登记。

页面只能调用 domain hooks。页面不得直接拼接 `/api/v1` 路径或解释 SSE wire frame。

## 9. 三端设计

### 9.1 WebUI

WebUI 使用 React 19、Vite 和 PWA。它使用由稳定浏览器运行时特征确定性计算的 browser fingerprint 身份。开发环境使用 Vite proxy。生产环境使用同源 reverse proxy。

WebUI 是 Windows/Linux 浏览器的首发目标。Android PWA 是后续目标。浏览器端不能读取本地 pair 文件或 MAC。PairGate 必须显示用户可以执行的配置步骤，但不得声称它提供强认证。

### 9.2 GUI

GUI 使用 Tauri 2。`src-tauri` 只提供以下能力：

- 读取 native identity 所需的系统信息。
- 保存 `hardware_id` 到系统 keyring。
- 打开 pair/config 文件或系统编辑器。
- 发送系统通知。
- 承载签名更新。

业务 API、领域状态、Policy、Call、Context 和错误文案保留在 TypeScript。GUI 的首发目标是 Windows/Linux。Android Tauri APK 和 macOS GUI 在 core 平台、TLS、身份和 SSE 行为完成验证后进入后续发布矩阵。

### 9.3 TUI

TUI 使用 Ink 5 和 Node `>=24.0.0`。它复用 `api-client` 和 `domain`，不依赖 `ui-core`。

当前命令包含：`status`、`tasks`、`task`、`agent`、`calls`、`history`、`context`、`config` 和 `pair`。`status` 和 `pair` 显示连接、设备白名单和人工配置状态。Executive、AgentOps、维护、shutdown、通用 operation、复杂布局、拖拽和原生通知作为后续 TUI 能力候选，使用统一后端需求总表和平台能力合同。TUI 使用 SSE 读取流式输出。

Windows/Linux 是 TUI 首发目标。Android Termux 和 macOS TUI 需要单独平台验证和发布方案。

## 10. 平台与发布矩阵

| 形态 | Windows/Linux | macOS | Android | 发布状态 |
|---|---|---|---|---|
| WebUI | 浏览器首发 | 目标 | 浏览器/PWA 后续目标 | 受同源代理和浏览器证书信任约束 |
| GUI | Tauri 2 首发 | 后续目标 | Tauri 2 APK 后续目标 | 需要平台构建、签名、身份和 SSE 冒烟 |
| TUI | Node/Ink 首发 | 后续目标 | Termux 待验证 | 发布形式待确定 |

当前矩阵区分“产品目标”和“实现证据”。`lens-core` 当前静态工程证据覆盖 Node 24 的 Windows/Linux CI。macOS、Android、Tauri updater、移动端后台 SSE、TLS 证书信任和真实浏览器代理行为均为“待运行验证”。

## 11. 安全与数据边界

- `lens-core` 的 pair 白名单是设备白名单，不是强身份认证。UI 文案必须保持该定义。
- facet 不保存 Provider API key、配置 secret 或完整 ModelAttempt diagnostics。
- `GET /api/v1/config` 返回的配置正文默认折叠。疑似 secret 字段默认打码。配置正文不进入持久化 Query cache。
- MAC、hardware ID、browser fingerprint 和 `client_id` 不进入普通日志。诊断视图只在用户明确请求时显示最小信息。
- GUI/TUI 的 keyring 失败必须显示明确错误。不得自动把 secret 写入普通文本文件。
- TLS 证书校验失败必须阻止连接。不得提供全局“跳过证书校验”选项。
- 连接地址、服务状态和 pair 状态属于高权限本地控制面。UI 必须对 Config 写入、Task purge、Direct Call、Call approve/reject/cancel 等动作提供明确确认。
- 通过 LAN 暴露 Server 时，facet 必须显示风险提示。当前身份机制不能抵抗同网络观察者复制身份材料的风险。

## 12. 测试与交付门禁

### 12.1 测试层

| 层 | 工具 | 重点 |
|---|---|---|
| contracts | Vitest | Envelope、错误码、事件、状态枚举、来源 metadata |
| api-client | Vitest | Header、身份摘要、解析、幂等、分页、Abort、SSE parser |
| domain | Vitest | Pair 状态机、同步状态机、Query key、ring buffer、revision 冲突 |
| React | React Testing Library | PairGate、连接状态、Call 审批、虚拟列表、敏感数据遮罩 |
| Web E2E | Playwright | 同源 proxy、health、SSE handshake、断线恢复、关键 mutation |
| Tauri | 平台 smoke | native identity、keyring、通知、更新器、窗口生命周期 |
| TUI | Vitest + snapshot/伪终端 | 命令路由、最小 cell diff、SSE 流式输出和错误提示 |

测试替身不得把 `AbortController.abort()` 伪装成 Server 已取消。SSE 测试必须覆盖 `subscription.ready`、sequence gap、overflow、epoch 变化和完整握手。

### 12.2 工程门禁

project 建立后，门禁命令以根 `package.json` 和 CI 的实际声明为准。设计目标包含：

```text
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
git diff --check
```

`platform-smoke.mjs` 至少检查 `/health/live`、`/health/ready`、身份 Header、SSE `subscription.ready`、Snapshot 对账和断线重连。涉及写操作时必须使用临时数据，并明确清理边界。没有 Provider、TLS、真实浏览器或真实平台证据时，报告必须标记“待运行验证”。

## 13. 未决项与风险

| 编号 | 项目 | 当前处理 | 状态 |
|---|---|---|---|
| O-01 | `contracts-types` 的快照格式和来源 commit | 使用 TypeScript + metadata 文件，当前记录 `89899a63083700f84f5b6e3fba2dc1a496f09bc8`。禁止运行时导入 core。 | 已实现，自动同步脚本待实现 |
| O-02 | Context Item GET 读取路径 | `CORE-01` 已注册；客户端可按 `read_route` 读取 Context detail。 | 已实现，真实 Wire 待运行验证 |
| O-03 | WebUI 生产 reverse proxy | 开发使用 Vite proxy。生产部署方案需要单独确定 Caddy/nginx 或集成 Server。 | 待决策 |
| O-04 | Tauri keyring 和 MAC API | 保留 Rust bridge。具体 crate、权限和 Windows/Linux/macOS 行为需要原型。 | 待验证 |
| O-05 | Android Tauri APK | 保留为后续产物。先验证 Tauri 2 构建、keyring、证书信任和后台 SSE。 | 待验证 |
| O-06 | 240fps 原生 GPU 路径 | 作为性能候选。需要具体场景、平台测量和 WebView 原型后进入实现评审。 | 待评估 |
| O-07 | API 版本和兼容窗口 | `contract_version`、source commit 和 digest 纳入 facet 构建 metadata。 | 待确定 |
| O-08 | macOS 首发支持 | 当前 core 静态工程证据只覆盖 Windows/Linux。macOS 暂列后续目标。 | 待验证 |

## 14. 实施顺序

1. 创建 project、TypeScript strict 配置和基础 package 边界。
2. 建立 `contracts-types` 生成器和来源 metadata 校验。
3. 实现 `api-client` 的 Envelope、错误、身份、Abort、分页和 mutation CAS。
4. 实现 SSE parser、握手、gap 检测和完整重连。
5. 实现 `domain` 的 Pair、连接、同步和流式 buffer 状态机。
6. 实现 WebUI 的 health、PairGate、Snapshot、Task、Agent 和 Calls 主路径。
7. 用 Playwright 验证同源 proxy、SSE handshake、断线恢复和关键 mutation。
8. 接入 Tauri 2 薄壳和 native identity，再验证 Windows/Linux 平台 smoke。
9. 接入 Ink TUI 和最小 cell diff，再验证 Node 24 运行路径。
10. 最后评估 Android、macOS、PWA 发布、更新器和高刷合成路径。

## 15. 设计验收标准

- [ ] 三端共享 `contracts-types`、`api-client` 和 `domain`。
- [ ] `ui-core` 不被 TUI 引用，`src-tauri` 不承载业务逻辑。
- [ ] 浏览器请求通过同源 proxy 或 reverse proxy，不依赖当前 Server 的 CORS 缺口。
- [ ] SSE 先订阅再读取 Snapshot。断线不依赖 replay。
- [ ] 实体状态来自 Snapshot/Route，SSE 只负责失效、时序和流式增量。
- [ ] Message 和 Direct Call 重试复用同一个 `Idempotency-Key`。
- [ ] 409 revision/pagination 冲突不会被静默覆盖。
- [ ] UI 不读取 Provider secret、pair 文件或 SQLite。
- [ ] 60fps/240fps 结论按测量和平台标记，不把设计目标写成运行事实。
- [ ] Windows/Linux 的 Node、WebUI、Tauri、TUI 和 SSE 冒烟通过后，才扩大平台发布矩阵。
