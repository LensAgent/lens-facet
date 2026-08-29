# lens-facet 前端 API 需求与适配合同

> 状态：当前 API 适配基线；118 条显式 Route 已在 `lens-core` 当前工作树注册
>
> 日期：2026-08-30
>
> 范围：`lens-facet` 的 WebUI、GUI 和 TUI 对 `lens-core` HTTP、SSE、Artifact 和本地能力的使用边界。
>
> 本文不修改 `lens-core` 的后端合同。本文把当前已注册的接口整理为 facet 的客户端适配合同，并记录后端协作和演进所需的客户端约束。后端协作需求总表见 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md)。
>
> 治理说明：本文已基于当前 `lens-core` 工作树重新核对。Project、Workspace、Session、Maintenance Route、110 个错误码和 118 条已注册显式 Route 已同步到当前客户端合同；`docs/2026-8-13-01/` 等日期快照仍按生命周期规则保留，不代表当前规范。

## 1. 事实来源与结论

### 1.1 事实来源

本合同采用以下输入：

- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\http\server.ts`：当前 HTTP Route、Schema、Handler、状态码和流响应。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\packages\contracts\src\domain.ts`：领域状态、分页和 `ChangedEntityRef`。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\packages\contracts\src\errors.ts`：错误码集合。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\packages\contracts\src\events.ts`：SSE 事件类型。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\store\store.ts`：Store 读取、写入、revision 和 response mapper。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\access\client-identity.ts`：客户端身份 Header 和 `client_id` 计算。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\access\pair-store.ts`：Pair 文件和人工验证流程。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\agent\runtime.ts`：Agent、Subagent、模型选择和运行时恢复入口。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\capability\core.ts`、`registry.ts`：Capability Definition、Schema、Adapter 和 Catalog。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\packages\contracts\src\capability.ts`、`adapter.ts`：Capability 与 AdapterManifest 的字段合同。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\config\schema.ts`、`runtime.ts`：Model、Role、Policy 和配置摘要。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\model\model-profile.ts`：Model Harness Profile 和 reasoning effort 约束。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\maintenance\controller.ts`：后台清理、Artifact GC 和维护结果。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\migrations\001-core.sql`：Context TurnGroup 状态和 ContextItem 字段。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\apps\server\src\modules\events\event-bus.ts`：SSE 订阅、顺序、心跳和溢出行为。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\2026-8-11-01\frontend-http-api-contract.md`：对上述代码的静态 HTTP 合同审计。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\2026-8-10-01\architecture-report.md`：lens-core 当前工程、运行入口和验证边界。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\2026-8-8-01\lens-core 前端技术栈与架构设计.md`：历史前端技术栈设计。它不覆盖当前 API 合同。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\architecture\harness-level2-architecture.md`：当前行为、不变量和 `A1-A12` 验收范围。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\architecture\harness-level3\02-http-access-contracts.md`：传输、身份、Pair、Envelope 和请求处理顺序。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\architecture\harness-level3\02a-http-route-schemas.md`：共享 Schema、分页、Route、Wire 类型和 Artifact 合同。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\docs\architecture\harness-level3\07-errors-events-observability.md`：错误、事件、SSE 时序和诊断边界。
- `C:\Users\Xiao Qing\CodingProjects\lens-core\CONTEXT.md`：`Canonical State` 和进程内派生对象的术语边界。
- [前端技术栈与架构基线](./frontend-tech-stack.md)：facet 的三端、Project、客户端分层和同步设计。

当前代码基线为 `lens-core/u/tuna@3481f8eb6e866baaa5991f3b4d8f76723497c63e`，并包含 sessionless Direct Call、可重放的原子 Session 创建、Provider 凭据预检和显式维护周期合同。本文的 Route 结论来自该基线和 `packages/api-client/src/routes.ts` 的合同快照。

facet 的静态门禁和本轮原生联调结果记录在 [webui-implementation.md](./webui-implementation.md)。当前 `lens-core/u/tuna` 的新增 Route、Schema、Session 首消息和 sessionless Direct Call 合同已完成源代码核对。

### 1.2 当前 Route 结论

`createServer()` 显式注册 118 条唯一 `method + path`。其中包含 Project 的 `PRJ-01..PRJ-11`、Project-scoped Workspace 的 `WSP-01..WSP-05`、Session 的 `SES-01..SES-09`、`CFG-02`、`CORE-24..CORE-35`、`MAINT-01` 和既有领域 Route。Fastify 派生的 `HEAD` 不计入业务能力；facet Catalog 登记相同的 118 条 Route。

Health Route 不需要客户端身份。所有 `/api/v1` Route 都需要有效身份和已验证的 Pair 记录。`HEAD` 是 Fastify 的派生行为，不是 facet 的业务能力。前端只调用 GET、POST、PUT、PATCH 和 DELETE 中实际需要的 Route。

### 1.3 前端完整性结论

现有 118 条显式 API 已覆盖本合同要求的 Project、Workspace、Task、Session、Agent、Subagent、Message、PendingMessage、Run/Step、Capability、Context、Call、Result、Artifact metadata、OpenAPI、Prometheus metrics、HTTP traces、结构化日志和显式维护周期。内部 Store 或 Runtime 方法存在仍不等于前端有额外 HTTP 合同。新增能力必须先登记后端资源、Route、Schema、错误、权限、事件和验收合同。

当前缺少独立 HTTP 合同的能力，以及已经存在但需要继续扩展的能力，统一登记在 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md) 的当前需求和后续候选需求中。包括 Project、First-class Session、Session-scoped Runtime、Pair 生命周期、通用操作、Recovery、shutdown、派生视图、Plugin/Adapter、Policy Runtime 和平台能力。

Pair 当前通过用户编辑 `config/pair.json` 完成人工验证。Artifact 当前通过 `ResultDocument.artifact_ids` 和 ART-01 响应头读取引用与元数据。这些是当前实现合同，不是后续能力的永久边界。

因此，facet 使用全部 118 条已注册显式 Route 实现当前 WebUI。第 9 节记录已被后端采用的增量合同，后续后端协作项由统一需求总表维护。

### 1.4 完整目标 API 集合

本合同的当前前端目标包含 118 条已注册显式 Route。该数量不包括 Fastify 派生 `HEAD`。Pair 管理、通用 operation 控制、SSE replay 和内部派生对象 API 作为后续候选需求登记；采用后扩展 Route Catalog。

| API 领域 | 已注册 Route | 目标 Route | 目标说明 |
|---|---:|---:|---|
| Health | 2 | 2 | 进程存活和就绪状态。 |
| Runtime Snapshot/SSE | 2 | 2 | Snapshot、事件通知和流式增量。 |
| Config | 4 | 4 | 当前配置读写、草稿校验和结构化选择项。 |
| Capability | 3 | 3 | 全局 Catalog、Capability detail 和 Agent assignment detail。 |
| Project | 11 | 11 | Project 列表、详情、创建前目录浏览、原生文件管理器/目录选择、Task 归属、归档和恢复。 |
| Workspace | 5 | 5 | Project-owned Workspace 列表、创建、详情、更新和删除。 |
| Task | 9 | 9 | 列表、创建、详情、metadata 修改、Agent 列表、归档、恢复和清理。 |
| Session | 10 | 10 | Session 列表、创建、详情、Snapshot、聚合 Message timeline、归档、恢复和 Agent Tree。 |
| Agent/Message | 18 | 18 | Agent 详情、metadata CAS、消息、PendingMessage 队列、取消、重试、能力和 Subagent 通信。 |
| Run/Step/Attempt/Partition 历史 | 12 | 12 | 分页历史、对象详情、输出快照、Goal 和 Timeline。 |
| Context/Override | 17 | 17 | Context、Override、Preview、Compaction、Fork、TurnGroup 和 Projection。 |
| Call/Result/Artifact | 12 | 12 | Call、Result、Artifact 下载、Artifact metadata 列表和详情；批量读取单独列在下一行。 |
| Batch read | 4 | 4 | Context Item、Message、Result 和 Call 的有界批量读取。 |
| Runtime diagnostics/log | 8 | 8 | 就绪、运行操作、存储摘要、结构化 Server log、AgentOps、OpenAPI、Prometheus metrics 和 HTTP traces。 |
| Maintenance cycle | 1 | 1 | 已注册 `MAINT-01`：显式触发一次后台维护等价周期。 |
| **合计** | **118** | **118** | **118 条已注册 Route。** |

第 4 节列出每一条 Route 的 ID 和路径。第 5 节列出已注册 Route 的请求、响应、错误和副作用。第 9 节列出已采用增量 Route 的完整合同。第 10 至 12 节定义客户端实现、验收和代码证据边界。

## 2. 全局 HTTP 合同

### 2.1 Base URL、Scheme 和代理

- Base URL 为 `${scheme}://${listen.host}:${listen.port}`。
- 业务路径固定以 `/api/v1` 开头。
- 当前配置文件的示例地址是 `http://127.0.0.1:4317`。该值不证明实际运行实例仍使用它。
- WebUI 开发环境必须使用 Vite proxy。生产环境必须使用同源 reverse proxy，或者由外层明确提供 CORS 和 OPTIONS 合同。
- GUI 和 TUI 可以直接访问用户配置的 `baseUrl`。
- 客户端不得自动把 HTTP 改成 HTTPS，也不得把 HTTPS 改成 HTTP。
- TLS 开启时，客户端必须校验证书链。客户端不得提供跳过证书校验的业务开关。

当前 Server 没有 CORS 插件、OPTIONS Route 或 `Access-Control-Allow-*` 响应头。直接跨源浏览器请求属于待运行验证范围，不是当前合同。

### 2.2 客户端身份 Header

每个 `/api/v1` 请求都必须带以下 Header。Header 名称按 HTTP 不区分大小写处理，但客户端固定使用表中的大小写。

| 客户端 | 必填 Header | 客户端实现要求 |
|---|---|---|
| WebUI | `X-Lens-Client-Kind: browser`、`X-Lens-Browser-Fingerprint`；选择 Project 后增加 `X-Lens-Project-Id` | Fingerprint 由稳定浏览器运行时特征确定性计算，不使用随机 UUID 或 localStorage 生成 identity。同一组 fingerprint material 必须得到同一 fingerprint；指纹不是 secret。Project Header 选择对应 ProjectRuntime，不提供身份认证。 |
| GUI/TUI | `X-Lens-Client-Kind: native`、`X-Lens-Client-Mac`、`X-Lens-Hardware-Id` | Hardware ID 优先使用系统 keyring。MAC 只在请求内存中使用，不写日志，不落盘。 |

身份规则：

- Native MAC 允许冒号或连字符输入。Server 规范化为小写冒号格式。
- Hardware ID 和 Browser Fingerprint 去除首尾 OWS 后必须为 1 至 1024 UTF-8 bytes，且不得包含 ASCII control。
- 每个身份 Header 最多出现一次。重复身份 Header 返回 `400 CLIENT_ID_INVALID`。
- 缺少身份 Header 返回 `401 CLIENT_ID_REQUIRED`。
- 客户端类型或身份值非法返回 `400 CLIENT_ID_INVALID`。
- `client_id` 由 Server 根据身份材料计算。前端可以按同一合同计算摘要用于诊断，但不能把它当作用户登录 ID。
- WebUI 的 fingerprint material 使用版本化、规范化的浏览器运行时特征摘要。浏览器类型、平台、语言、硬件并发度、触控能力、时区、显示色深和可用 WebGL renderer 参与计算；同一 material 不能通过刷新或多 Tab 竞态产生多个 identity。
- 该确定性 fingerprint 不保证不同浏览器或不同用户全局唯一，也不能防止客户端伪造；需要唯一设备密钥时必须使用 native host、扩展或服务端签发凭据。

### 2.3 Pair 流程的当前实现

当前 Pair 流程使用人工配置文件，而不是 HTTP 管理 API。facet 当前通过 PairGate 展示等待状态，并通过本地能力打开 `config/pair.json`。Pair 生命周期 API 的候选合同登记在 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md)。

当前流程如下：

```mermaid
sequenceDiagram
    participant F as "Facet"
    participant C as "lens-core"
    participant P as "config/pair.json"
    participant U as "用户"
    F->>C: "请求 /api/v1 + 身份 Header"
    C->>P: "未知 client_id 写入 isVerified=false"
    C-->>F: "403 CLIENT_UNVERIFIED, retryable=true"
    F-->>U: "显示待人工验证状态"
    U->>P: "把对应记录改为 isVerified=true"
    C->>P: "文件监听并重新加载"
    F->>C: "退避轮询 health/ready 或原请求"
    C-->>F: "200，前端建立 SSE 并读取 Snapshot"
```

前端必须遵守以下行为：

1. 收到 `403 CLIENT_UNVERIFIED` 时显示 PairGate。
2. PairGate 必须说明用户需要手工编辑 `config/pair.json`。
3. PairGate 不得把 Pair 白名单描述为强身份认证。
4. WebUI 不得读取本地 Pair 文件。它只能展示 `client_id`、身份类型和人工操作提示。
5. GUI/TUI 可以通过 Tauri 或本地系统能力打开 Pair 文件所在目录或编辑器，但该动作不经过 HTTP。
6. 前端可以有限退避重试健康检查和原业务请求。收到 `CLIENT_UNVERIFIED` 时不得快速循环请求。
7. Pair 被撤销时，已有 SSE 连接可能直接关闭。前端必须回到 PairGate 或重新执行身份握手。

Pair 文件损坏或达到容量上限时，Health/Ready 或 API 请求可能返回 `503 PAIR_FILE_INVALID` 或 `503 PAIR_FILE_CAPACITY`。这些错误不是前端通过 API 修复的。

### 2.4 JSON 请求和响应 Envelope

普通 JSON 请求必须使用 `Content-Type: application/json`。普通 JSON 响应使用 `application/json; charset=utf-8`，结构固定为：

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

Artifact 和已建立的 SSE 不使用 JSON Envelope。`api-client` 必须保留 `httpStatus`、`code`、`retryable`、`details` 和 `correlationId`。非 JSON 响应、解析失败、网络断开和流开始后的错误统一为 `LensApiError`。

### 2.5 Schema 和通用数据约束

- Params、Query 和 Body 的顶层 object 都禁止未知字段。
- AJV 不做类型转换，也不删除未知字段。
- Body 顶层不得包含 `source`、`role`、`authority` 或 `client_id`。否则返回 `400 RESERVED_FIELD_FORBIDDEN`。
- `Id` 使用 `^[A-Za-z0-9._:-]+$`。JSON Schema 上限为 128 字符。动态路径的实际长度上限受 Fastify 参数实现影响，超过 100 的行为待运行验证。
- `Identifier` 使用 `^[A-Za-z0-9._:-]+$`，最多 64 字符。
- `ModelRef` 最多 512 UTF-8 bytes。它必须符合 Server 的 provider/model reference 格式。
- 新对象 ID 使用类似 `${prefix}:${randomUUID()}` 的不透明字符串。前端不得依赖前缀之外的格式。
- `Revision` 是 JSON safe integer，范围为 `0..9007199254740991`。
- `state_revision` 和 `metadata_revision` 在 Snapshot、Ready 和 SSE 中是十进制字符串。前端必须按字符串处理，不能转为 JavaScript `number`。
- 时间值使用带 `Z` 的 RFC 3339 UTC 字符串。
- Digest 使用 `sha256:` 加 64 个小写十六进制字符。
- `Text` 非空，最多 1,048,576 字符和 1,048,576 UTF-8 bytes。
- `ShortText` 非空，最多 256 字符和 1,024 UTF-8 bytes。
- `Rfc3339Utc` 必须是可解析且以 `Z` 结尾的 UTC 时间字符串。
- 主 Server body limit 为 4 MiB。超限返回 `413 REQUEST_TOO_LARGE`。
- 可选字段省略时不是 `null`。只有合同明确允许的字段可以为 `null`。

### 2.5.1 共享 Schema 的精确定义

前端边界校验必须与以下约束一致。前端可以提前拒绝明显无效输入，但 Server 仍是最终校验者。`maxUtf8Bytes` 按 UTF-8 byte 计算，不按 JavaScript UTF-16 code unit 计算。

```ts
const OpaqueIdSchema = /^[A-Za-z0-9._:-]{1,128}$/;
const DigestSchema = /^sha256:[0-9a-f]{64}$/;
const ShortTextSchema = { minLength: 1, maxLength: 256, maxUtf8Bytes: 1024 };
const RequestTextSchema = { minLength: 1, maxUtf8Bytes: 1048576 };
const ResponseTextSchema = { maxUtf8Bytes: 1048576 };
const ConfigRequestContentSchema = { maxUtf8Bytes: 2097152 };
const ProviderCallIdSchema = {
  minLength: 1,
  maxUtf8Bytes: 4096,
  pattern: '^[^\\u0000-\\u001F\\u007F]+$'
};
const IdentifierSchema = /^[A-Za-z0-9._:-]{1,64}$/;
const ProviderIdSchema = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const RevisionSchema = { minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const DecimalRevisionStringSchema = /^(0|[1-9][0-9]*)$/;
const DecimalByteCountSchema = /^(0|[1-9][0-9]*)$/;
const CollectionRevisionSchema = { minLength: 1, maxLength: 256, maxUtf8Bytes: 512 };
const EntityIdArraySchema = { minItems: 1, maxItems: 1000, uniqueItems: true };
const CompleteEntityOrderSchema = { minItems: 1, uniqueItems: true };
const ProjectionStagesSchema = {
  values: ['tool_result_budget', 'snip', 'microcompact', 'context_collapse'],
  minItems: 1,
  maxItems: 4,
  uniqueItems: true
};
```

额外规则如下：

- `ModelRef` 长度为 3 至 512 UTF-8 bytes，格式为 `provider/model`。Provider ID 使用 `ProviderIdSchema`。Provider 内模型 ID 可以包含后续 `/`，但不得包含空白、ASCII control 或空段。
- `state_revision` 和 `metadata_revision` 使用无前导零的规范十进制字符串，范围为 SQLite signed int64。前端必须按整数语义比较，不能转成 JavaScript `Number`。
- `collection_revision` 是不透明一致性令牌。它可以是规范十进制、归档 Task 组合值或 digest。客户端只做完整字符串相等比较。
- `capability_ids`、`turn_group_ids` 使用 `EntityIdArraySchema`。`ordered_turn_group_ids` 必须提交完整的未锁定集合，使用不设 `maxItems` 的 `CompleteEntityOrderSchema`。
- Direct Call `arguments` 是 JSON object，键至少 1 个字符。整个请求仍受 4 MiB body limit 约束。
- 所有 `Type.Object` 使用 `additionalProperties=false`。未知字段、显式 `null`、重复 Query 和重复 Header 不能静默忽略。

### 2.6 错误和状态码

所有普通 JSON Route 都可能返回身份、Schema、body limit、内部错误和 readiness 错误。每个 Route 的额外错误列在第 5 节。

| HTTP | 错误码或错误族 | 前端处理 |
|---:|---|---|
| 400 | `CLIENT_ID_INVALID`、`SCHEMA_INVALID`、`RESERVED_FIELD_FORBIDDEN`、`IDEMPOTENCY_KEY_INVALID`、`PAGE_CURSOR_INVALID` | 修正请求，不自动重试。 |
| 401 | `CLIENT_ID_REQUIRED` | 检查身份 Provider 配置。 |
| 403 | `CLIENT_UNVERIFIED` | 显示 PairGate，有限退避轮询。 |
| 404 | `*_NOT_FOUND`、`ROUTE_NOT_FOUND` | 对象缺失时移除本地对象或显示不存在。不要重试固定 ID。 |
| 405 | `METHOD_NOT_ALLOWED` | 视为客户端 Route 错误。读取 `Allow` 仅用于诊断。 |
| 409 | `REVISION_CONFLICT`、`PAGE_REVISION_CONFLICT`、状态冲突、幂等键冲突 | 重新读取状态或第一页。不得静默覆盖。 |
| 413 | `REQUEST_TOO_LARGE`、`SNAPSHOT_TOO_LARGE` | 缩小请求或改用分页。不要自动重试相同请求。 |
| 416 | `RANGE_NOT_SATISFIABLE` | 修正单 Range。 |
| 422 | `CONFIG_INVALID`、`CAPABILITY_*`、`CALL_ARGUMENTS_INVALID`、`CONTEXT_*` | 显示业务校验错误。 |
| 428 | `MESSAGE_REQUEST_KEY_REQUIRED`、`DIRECT_REQUEST_KEY_REQUIRED` | 生成 Idempotency-Key 后重新发送。 |
| 500 | `CONTEXT_BUILD_FAILED`、`INTERNAL_ERROR` | 先读取状态。只有合同明确允许时才重试。 |
| 502 | `COMPACTION_FAILED` | 显示压缩失败。根据 Run/Context 状态决定是否调用 retry。 |
| 503 | `STARTUP_PENDING`、`STORE_UNAVAILABLE`、`PAIR_FILE_INVALID`、`PAIR_FILE_CAPACITY`、适配器和恢复错误 | 读取 health/ready，按 `retryable` 决定退避。 |

错误码集合来自 `packages/contracts/src/errors.ts`。未在当前 Handler 中抛出的声明错误码不能视为某条 Route 的可达错误。

### 2.6.1 完整 ErrorCode 定义

前端合同必须保留后端声明的全部 ErrorCode。某些代码只在异步 Runtime、Recovery 或内部 Store 路径中出现。它们仍必须保留在 `contracts-types`，因为它们可能出现在 Run、Step、Attempt、Call、Result、Snapshot 或 SSE 的状态字段中。

```ts
type ErrorCode =
  | 'CLIENT_ID_REQUIRED'
  | 'CLIENT_ID_INVALID'
  | 'CLIENT_UNVERIFIED'
  | 'PAIR_FILE_INVALID'
  | 'PAIR_FILE_CAPACITY'
  | 'REQUEST_TOO_LARGE'
  | 'ROUTE_NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'RESERVED_FIELD_FORBIDDEN'
  | 'SCHEMA_INVALID'
  | 'CONFIG_INVALID'
  | 'CONFIG_CONFLICT'
  | 'ADAPTER_INCOMPATIBLE'
  | 'CAPABILITY_DEFINITION_INVALID'
  | 'CAPABILITY_CONFLICT'
  | 'CAPABILITY_UNAVAILABLE'
  | 'CAPABILITY_NOT_ASSIGNED'
  | 'CAPABILITY_NOT_LOADED'
  | 'PROJECT_NOT_FOUND'
  | 'PROJECT_ARCHIVED'
  | 'PROJECT_NOT_ARCHIVABLE'
  | 'PROJECT_REGISTRY_INVALID'
  | 'PROJECT_REGISTRY_CAPACITY'
  | 'PROJECT_NAME_INVALID'
  | 'WORKSPACE_NOT_FOUND'
  | 'WORKSPACE_NAME_INVALID'
  | 'WORKSPACE_PATH_INVALID'
  | 'WORKSPACE_BUSY'
  | 'WORKSPACE_NOT_DELETABLE'
  | 'SESSION_NOT_FOUND'
  | 'SESSION_ARCHIVED'
  | 'SESSION_NOT_ARCHIVABLE'
  | 'SLASH_COMMAND_NOT_FOUND'
  | 'TASK_NOT_FOUND'
  | 'AGENT_NOT_FOUND'
  | 'RUN_NOT_FOUND'
  | 'STEP_NOT_FOUND'
  | 'MODEL_ATTEMPT_NOT_FOUND'
  | 'MESSAGE_NOT_FOUND'
  | 'PENDING_MESSAGE_NOT_FOUND'
  | 'PENDING_MESSAGE_SET_CONFLICT'
  | 'CONTEXT_ITEM_NOT_FOUND'
  | 'AGENT_PARENT_INVALID'
  | 'AGENT_BUSY'
  | 'RUN_TERMINAL'
  | 'RUN_NOT_RETRYABLE'
  | 'REVISION_CONFLICT'
  | 'TASK_ARCHIVED'
  | 'TASK_NOT_ARCHIVABLE'
  | 'PURGE_REFERENCE_CONFLICT'
  | 'PAGE_CURSOR_INVALID'
  | 'PAGE_REVISION_CONFLICT'
  | 'SNAPSHOT_TOO_LARGE'
  | 'STARTUP_PENDING'
  | 'CONTEXT_LOCKED'
  | 'CONTEXT_ORDER_INVALID'
  | 'CONTEXT_GROUP_INVALID'
  | 'CONTEXT_BUILD_FAILED'
  | 'CONTEXT_OVERRIDE_CONFLICT'
  | 'CONTEXT_OVERRIDE_OVERLAP'
  | 'CONTEXT_OVERRIDE_NOT_FOUND'
  | 'FORK_SOURCE_CHANGED'
  | 'SUBAGENT_TARGET_INVALID'
  | 'SUBAGENT_INPUT_REQUIRED'
  | 'MESSAGE_REQUEST_KEY_REQUIRED'
  | 'MESSAGE_REQUEST_KEY_CONFLICT'
  | 'IDEMPOTENCY_KEY_INVALID'
  | 'CALL_NOT_FOUND'
  | 'CALL_STATE_CONFLICT'
  | 'CALL_ARGUMENTS_INVALID'
  | 'CALL_WAITING_USER'
  | 'USER_INPUT_INVALID'
  | 'POLICY_PRESET_MISSING'
  | 'PROVIDER_CREDENTIAL_MISSING'
  | 'POLICY_REQUIRES_DIRECT_CALL'
  | 'DIRECT_REQUEST_KEY_REQUIRED'
  | 'DIRECT_REQUEST_KEY_CONFLICT'
  | 'PARTITION_CONFLICT'
  | 'MODEL_STREAM_FAILED'
  | 'MODEL_ATTEMPT_CONFLICT'
  | 'MODEL_CONTEXT_LIMIT'
  | 'MODEL_MEDIA_TOO_LARGE'
  | 'MODEL_TOOL_BLOCK_INVALID'
  | 'COMPACTION_FAILED'
  | 'CALL_TIMEOUT'
  | 'WORKER_START_FAILED'
  | 'WORKER_EXIT_NONZERO'
  | 'WORKER_TIMEOUT'
  | 'WORKER_CANCELLED'
  | 'LSP_SERVER_UNAVAILABLE'
  | 'LSP_PROTOCOL_ERROR'
  | 'RESULT_NORMALIZATION_FAILED'
  | 'RESULT_TOO_LARGE'
  | 'MCP_SERVER_UNAVAILABLE'
  | 'MCP_PROTOCOL_ERROR'
  | 'MCP_TOOL_EXECUTION_FAILED'
  | 'EXECUTOR_UNAVAILABLE'
  | 'EXECUTOR_UNVERIFIED'
  | 'ARTIFACT_NOT_FOUND'
  | 'RESULT_NOT_FOUND'
  | 'RANGE_NOT_SATISFIABLE'
  | 'OUTCOME_UNKNOWN'
  | 'STORE_BUSY'
  | 'STORE_UNAVAILABLE'
  | 'STORE_CONSTRAINT_FAILED'
  | 'MIGRATION_FAILED'
  | 'RECOVERY_INCOMPLETE'
  | 'INTERNAL_ERROR';

interface LensApiErrorShape {
  code: ErrorCode | string;
  message: string;
  retryable: boolean;
  details: Record<string, unknown>;
  httpStatus: number;
  correlationId: string;
}
```

`ErrorEnvelope.error.code` 优先按 `ErrorCode` 解析。后端新增未知错误码时，客户端必须保留原字符串并进入未知错误分支，不能丢弃响应。客户端只依据 `retryable`、HTTP 方法和本节的幂等规则决定重试，不根据错误码名称猜测重试安全性。

### 2.7 分页合同

所有分页响应使用：

```ts
interface Page<T> {
  items: readonly T[];
  next_cursor: string | null;
  collection_revision: string;
}
```

规则：

- `limit` 是 query string。有效范围为 `1..min(500, snapshot.pageSizeMax)`。省略时使用 Server 默认值。
- `cursor` 是不透明 Base64URL 字符串。前端不得解析、修改、跨 Route 复用或持久化为业务字段。
- Cursor 绑定 Route、过滤条件、集合 revision 和最后一项 key。
- Cursor 不匹配返回 `400 PAGE_CURSOR_INVALID`。
- 集合 revision 变化返回 `409 PAGE_REVISION_CONFLICT`。
- 所有列表使用稳定 keyset 排序，没有 offset 和通用 `sort` 参数。
- SSE 的 `entity.changed` 只能使列表失效。前端必须重新读取列表，不得用事件顺序自行重建分页集合。

### 2.8 Revision、幂等和事务

- 读取对象时保存对象 `revision`。写入时把它作为 `expected_revision` 或对应的 context revision 发送。
- `409 REVISION_CONFLICT` 后必须重新读取。前端不得自动以旧正文覆盖新正文。
- `PUT /api/v1/config` 使用 `expected_file_digest`，不是对象 revision。
- 在当前已注册的 Route 中，只有发送消息和 Direct Call 要求 `Idempotency-Key`；新增 CORE-10 至 CORE-12 也必须使用幂等键。
- `Idempotency-Key` 必须匹配 `^[A-Za-z0-9._:-]{1,128}$`。
- 同一次用户动作只生成一个 key。网络超时或响应丢失时，必须复用同一个 key 和完全相同的请求正文。
- `POST /api/v1/agents/:agent_id/messages` 成功后返回 `202`。这只表示消息和必要的 Run 已持久化，不表示模型完成。
- `POST /api/v1/calls` 成功后返回 `202`。这只表示 Direct Call 已排队，不表示 Call 完成。
- 大多数 Store mutation 在一个 SQLite transaction 中提交。commit 后才发布 `entity.changed`。
- Task purge 在数据库提交后删除 Artifact 文件。文件删除失败可能返回内部错误，但数据库删除不会回滚。
- Context compact 包含 Store transaction、Provider 调用和后续提交。HTTP Abort 只停止前端等待，不等同于取消压缩。

### 2.9 缓存、取消和重试

- 普通 JSON 没有 HTTP `ETag`、`Last-Modified` 或条件请求合同。使用 TanStack Query 和 SSE 失效管理应用缓存。
- Artifact 有 `ETag`，但 Server 没有 `If-None-Match`、`If-Range` 或 `304` 合同。
- Artifact 可以使用新的单 Range GET 续传。前端必须核对最终长度和已知 ETag。
- GET 读取可以在明确的网络失败时重试。
- Mutation 只有在请求语义允许且使用相同幂等 key 时才能重试。
- `retryable=false` 的错误不得自动重试。
- 普通 Handler 不监听 HTTP disconnect。`AbortController` 只取消客户端等待。

## 3. 共享 Wire 类型

以下类型是 facet 边界层的最小类型。HTTP response 没有更窄 Schema 的嵌套字段必须保留为 `unknown`。

```ts
type Id = string;
type Digest = `sha256:${string}`;
type Rfc3339Utc = string;
type Revision = number;

type RunStatus =
  | 'READY' | 'RUNNING' | 'WAITING'
  | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'INTERRUPTED';
type StepStatus =
  | 'MODEL_STREAMING' | 'WAITING_CALLS'
  | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'INTERRUPTED';
type AttemptStatus =
  | 'PREPARED' | 'STREAMING' | 'COMPLETED'
  | 'FAILED' | 'CANCELLED' | 'INTERRUPTED';
type CallState =
  | 'WAITING_REVIEW' | 'WAITING_USER' | 'QUEUED'
  | 'EXECUTING' | 'COMPLETED' | 'YIELDED';

interface TaskSummary {
  task_id: Id; title: string; archived_at: Rfc3339Utc | null;
  purge_after: Rfc3339Utc | null; created_at: Rfc3339Utc;
  updated_at: Rfc3339Utc; revision: Revision;
}

interface AgentSummary {
  agent_id: Id; task_id: Id; parent_agent_id: Id | null;
  is_subagent: boolean; subagent_list: Id[]; name: string;
  model_reference: string; model_reasoning_effort: string;
  policy_preset: string; revision: Revision;
}

interface SessionSummary {
  session_id: Id; agent_id: Id; context_revision: Revision;
  context_high_water: number; pending_seq_high_water: number;
}

interface RunSummary {
  run_id: Id; session_id: Id; retry_of_run_id: Id | null;
  initial_step_pending: boolean; tool_continuation_pending: boolean;
  status: RunStatus; created_at: Rfc3339Utc; started_at: Rfc3339Utc | null;
  ended_at: Rfc3339Utc | null; error_code: string | null; revision: Revision;
}

interface StepSummary {
  step_id: Id; run_id: Id; step_ordinal: number; status: StepStatus;
  stream_closed: boolean; reactive_compaction_attempted: boolean;
  assistant_message_id: Id | null; created_at: Rfc3339Utc;
  ended_at: Rfc3339Utc | null; error_code: string | null; revision: Revision;
}

interface StepHistorySummary extends StepSummary {
  input_message_ids: Id[]; goal_message_ids: Id[];
  context_revision_at_start: Revision; context_high_water: number;
}

interface ModelAttemptSummary {
  attempt_id: Id; attempt_kind: 'agent' | 'compaction'; session_id: Id;
  step_id: Id | null; operation_id: Id | null;
  operation_purpose: 'manual' | 'automatic' | 'reactive' | 'fork' | null;
  operation_run_id: Id | null; operation_step_id: Id | null;
  attempt_ordinal: number; status: AttemptStatus;
  reason: 'initial' | 'provider_retry' | 'fallback' | 'reactive_compaction';
  model_reference: string; model_reasoning_effort: string;
  content_started_at: Rfc3339Utc | null;
  provider_input_tokens: number | null; provider_output_tokens: number | null;
  provider_context_window_tokens: number | null; error_code: string | null;
  revision: Revision;
}

interface PartitionSummary {
  partition_id: Id; step_id: Id; attempt_id: Id; partition_ordinal: number;
  kind: 'parallel' | 'serial'; is_closed: boolean;
  started_at: Rfc3339Utc | null; completed_at: Rfc3339Utc | null;
}

interface CallSummary {
  call_id: Id; source: 'user' | 'llm'; session_id: Id | null;
  workspace_id: Id | null; step_id: Id | null;
  attempt_id: Id | null; partition_id: Id | null;
  partition_ordinal: number | null; partition_kind: 'parallel' | 'serial' | null;
  call_ordinal: number | null; requested_capability: string;
  capability_id: string | null; policy_value: PolicyValue | null;
  effect_scope: 'read_only' | 'workspace_write' | 'external' | 'full' | null;
  state: CallState; wait_reason: 'user_input' | 'policy_review' | null;
  auto_review_passed: boolean | null; user_prompt: UserQuestionPrompt | null;
  outcome: 'success' | 'failed' | 'cancelled' | 'interrupted' | null;
  outcome_unknown: boolean; error_code: string | null; revision: Revision;
}

interface ContextItemSummary {
  context_item_id: Id; session_id: Id; ordinal: number;
  kind: 'message' | 'result' | 'artifact' | 'compaction'; source_id: Id;
  turn_group_id: Id; visible: boolean; created_at: Rfc3339Utc; revision: Revision;
}

interface MessageDocument {
  message_id: Id; agent_id: Id; role: 'system' | 'user' | 'assistant' | 'tool';
  origin: 'system' | 'user' | 'llm' | 'agent'; origin_agent_id: Id | null;
  body_text: string; structured: MessageStructuredData | null;
  created_at: Rfc3339Utc; updated_at: Rfc3339Utc; revision: Revision;
}

interface ContextOverrideDocument {
  context_override_id: Id; session_id: Id; turn_group_id: Id;
  target_kind: 'turn_group' | 'context_item' | 'message_part' | 'call';
  target_key: Id; mode: 'replace' | 'append_note'; body_text: string;
  source_digest: Digest; created_at: Rfc3339Utc;
  updated_at: Rfc3339Utc; revision: Revision;
}

interface ResultDocument {
  result_id: Id; call_id: Id;
  outcome: 'success' | 'failed' | 'cancelled' | 'interrupted';
  text: string | null; structured: unknown | null; artifact_ids: Id[];
  truncated: boolean; created_at: Rfc3339Utc;
}

interface TurnGroupSummary {
  turn_group_id: Id; session_id: Id; ordinal: number;
  kind: 'singleton' | 'assistant_turn' | 'compaction' | 'side_effect_ledger';
  state: 'OPEN' | 'COMPLETE' | 'ABORTED'; locked: boolean; visible: boolean;
  item_count: number; first_item_ordinal: number; last_item_ordinal: number;
  created_at: Rfc3339Utc; completed_at: Rfc3339Utc | null; revision: Revision;
}

interface ContextItemDetail extends ContextItemSummary {
  source_route: string; source_kind: ContextItemSummary['kind'];
  editable: boolean; locked: boolean;
}

interface ProjectionDecisionDocument {
  anchor_context_item_id: Id;
  stage: 'tool_result_budget' | 'snip' | 'microcompact' | 'context_collapse';
  decision_key: string; source_set_digest: Digest;
  override_set_digest: Digest | null; tokenizer_id: string;
  stage_version: string; config_digest: Digest;
  decision: unknown; created_at: Rfc3339Utc;
}

interface GoalDocument {
  step_id: Id; source_digest: Digest; source_byte_length: number;
  truncated: boolean;
  messages: Array<{
    message_id: Id; origin: string; origin_agent_id: Id | null;
    body_byte_length: number; body_sha256: Digest; body_text: string;
  }>;
}

interface StepOutputSnapshot {
  step_id: Id; attempt_id: Id | null; assistant_message_id: Id | null;
  text: string; thinking: string; incomplete: boolean;
  stream_closed: boolean; last_persisted_stream_sequence: number | null;
  attempt_revision: Revision; step_revision: Revision;
  source: 'assistant_message' | 'partial_attempt' | 'none';
}

interface BatchReadResponse<T> {
  items: T[]; missing_ids: Id[]; state_revision: string;
  generated_at: Rfc3339Utc;
}

interface CapabilityDetail {
  capability_id: Id; kind: string; name: string; short_description: string;
  search_hints: string[]; load_mode: 'eager' | 'deferred';
  model_surfaces: string[]; definition_version: string; definition_digest: Digest;
  input_schema: unknown | null; output_schema: unknown | null;
  static_effect_scope: 'read_only' | 'workspace_write' | 'external' | 'full' | null;
  timeout_ms: number; output_limit_bytes: number;
  adapter: {
    adapter_id: string; adapter_version: string; platforms: string[];
    runtimes: string[]; effect_scopes: string[]; contract_versions: Record<string, string>;
  };
}

interface ConfigOptions {
  config_digest: Digest; catalog_revision: string;
  models: Array<{
    provider_id: string; model_reference: string;
    credential_status: 'available' | 'missing' | 'not_required';
    allowed_reasoning_efforts: string[];
    default_reasoning_effort: string; harness_profile_id: string;
    harness_profile_version: number; context_window_tokens: number | null;
    usage_reliable: boolean | null; cache_supported: boolean | null;
  }>;
  model_profiles: Array<{
    id: string; version: number; allowed_reasoning_efforts: string[];
    default_reasoning_effort: string;
    reasoning_state_round_trip: 'required' | 'optional' | 'forbidden';
    thinking_continuation: 'required' | 'optional' | 'forbidden';
    structured_output: 'supported' | 'unsupported';
    cache_enabled_by_default: boolean;
  }>;
  roles: Array<{
    role: 'agent' | 'subagent' | 'compactor' | 'auto-review';
    default_model_reference: string; default_reasoning_effort: string;
    fallback_model_references: string[]; policy_preset: string | null;
  }>;
  policy_presets: Array<{
    name: string; values: Record<string, 'read_only' | 'workspace_write' | 'external' | 'ask' | 'auto_approve' | 'full_access'>;
    value_descriptions: Record<'read_only' | 'workspace_write' | 'external' | 'ask' | 'auto_approve' | 'full_access', string>;
  }>;
  effect_scope_descriptions: Record<'read_only' | 'workspace_write' | 'external' | 'full', string>;
}

interface RuntimeDiagnostics {
  instance_epoch: Id; state_revision: string; metadata_revision: string;
  config_digest: Digest; pair_digest: Digest; runtime_contract_digest: Digest;
  readiness: { status: 'ready' | 'blocked'; blocker_code: string | null };
  pending_restart: string[]; access_contract: unknown;
}
```

### 3.1 Level 3 公共 Wire 类型补全

以下定义补充 Snapshot、Config、Capability、PendingMessage、运行时 Step 和结构化 Message 所需的公共类型。字段名和枚举值必须保持 `lens-core` 的 `snake_case` 合同。没有更窄 Schema 的字段继续使用 `unknown`。

```ts
type PolicyValue =
  | 'read_only' | 'workspace_write' | 'external' | 'ask' | 'auto_approve' | 'full_access';
type EffectScope = 'read_only' | 'workspace_write' | 'external' | 'full';
type ResourceAccess = 'read' | 'write' | 'exclusive';

interface Revisioned {
  revision: Revision;
}

interface AgentSessionRuntimeSummary {
  session_id: Id; agent_id: Id; context_revision: Revision;
  context_high_water: number; pending_seq_high_water: number;
}

interface PendingMessageSummary {
  pending_message_id: Id; session_id: Id; message_id: Id;
  pending_seq: number; created_at: Rfc3339Utc;
}

interface StepRuntimeSummary extends Revisioned {
  step_id: Id; run_id: Id; step_ordinal: number; status: StepStatus;
  stream_closed: boolean; reactive_compaction_attempted: boolean;
  assistant_message_id: Id | null; created_at: Rfc3339Utc;
  ended_at: Rfc3339Utc | null; error_code: string | null;
}

interface PartitionRuntimeSummary {
  partition_id: Id; step_id: Id; attempt_id: Id; partition_ordinal: number;
  kind: 'parallel' | 'serial'; is_closed: boolean;
  started_at: Rfc3339Utc | null; completed_at: Rfc3339Utc | null;
}

interface AttentionItem {
  code: string;
  entity_type: 'task' | 'agent' | 'run' | 'step' | 'model_attempt' | 'call' | 'config';
  entity_id: Id;
}

interface CapabilityAssignmentSummary {
  agent_id: Id; capability_id: Id; definition_version: string;
  definition_digest: Digest; load_mode: 'eager' | 'deferred';
  assigned_by: string; assigned_at: Rfc3339Utc;
}

interface LoadedCapabilitySummary extends Revisioned {
  agent_id: Id; capability_id: Id; definition_digest: Digest;
  loaded_by: 'eager' | 'capability_search' | 'user' | 'parent_copy';
  loaded_at: Rfc3339Utc;
}

interface CapabilityCatalogEntry {
  capability_id: Id;
  kind: 'skill' | 'lsp' | 'tool' | 'function' | 'mcp' | 'command';
  name: string; short_description: string; search_hints: string[];
  load_mode: 'eager' | 'deferred';
  model_surfaces: Array<'callable_schema' | 'prompt_instruction'>;
  definition_version: string; definition_digest: Digest;
}

interface SchemaIssue {
  path: string; code: string; message: string;
}

interface AccessContractSummary {
  provider: 'core'; mode: string; compatibility_deviations: string[];
}

type ProviderNeutralPart =
  | { part_id: Id; type: 'text' | 'thinking'; text: string }
  | { part_id: Id; type: 'tool_use'; call_id: Id; provider_call_id: string;
      capability_id: Id | null; arguments: Record<string, unknown> | null };

type MessageStructuredData =
  | { kind: 'provider_neutral'; parts: ProviderNeutralPart[];
      incomplete: boolean; attempt_id: Id | null }
  | { kind: 'compaction'; metadata: Record<string, unknown> }
  | { kind: 'side_effect_ledger'; attempt_id: Id;
      termination_kind: 'failed' | 'cancelled' | 'interrupted';
      entries: Array<Record<string, unknown>> };

interface ChangedEntityRef {
  entity_type:
    | 'project' | 'task' | 'agent' | 'session' | 'pending_message' | 'run' | 'step'
    | 'model_attempt' | 'partition' | 'call' | 'message' | 'context_item'
    | 'context_override' | 'result' | 'artifact' | 'capability_assignment'
    | 'loaded_capability';
  entity_id: Id;
  owner_id: Id | null;
  read_route: string;
  revision: Revision | null;
  change: 'created' | 'updated' | 'deleted';
  project_id?: Id;
  task_id?: Id;
  session_id?: Id;
  agent_id?: Id;
}

interface RuntimeSnapshot {
  instance_epoch: Id; state_revision: string; metadata_revision: string;
  config_digest: Digest; pair_digest: Digest; runtime_contract_digest: Digest;
  generated_at: Rfc3339Utc; access_contract: AccessContractSummary;
  tasks: TaskSummary[]; agents: AgentSummary[];
  agent_sessions: AgentSessionRuntimeSummary[];
  pending_messages: PendingMessageSummary[]; runs: RunSummary[];
  steps: StepRuntimeSummary[]; model_attempts: ModelAttemptSummary[];
  partitions: PartitionRuntimeSummary[]; calls: CallSummary[];
  attention: AttentionItem[];
  capability_assignments: CapabilityAssignmentSummary[];
  loaded_capabilities: LoadedCapabilitySummary[];
}

interface ConfigDocument {
  content: string | null; content_omitted: boolean;
  file_size_bytes: string; file_digest: Digest; active_config_digest: Digest;
  file_valid: boolean; validation_errors: SchemaIssue[];
  applied_hot: string[]; pending_restart: string[];
}
```

补充类型：

- `CapabilityCatalogEntry`：`capability_id`、`kind`、`name`、`short_description`、`search_hints`、`load_mode`、`model_surfaces`、`definition_version`、`definition_digest`。
- `CapabilityAssignmentSummary`：`agent_id`、`capability_id`、`definition_version`、`definition_digest`、`load_mode`、`assigned_by`、`assigned_at`。
- `LoadedCapabilitySummary`：`agent_id`、`capability_id`、`definition_digest`、`loaded_by`、`loaded_at`、`revision`。
- `AgentCapabilityState`：`agent_id`、`agent_revision`、`assignment_digest`、`catalog_digest`、`assigned_count`、`loaded_count`。
- `ContextRevisionResponse`：`session_id`、`context_revision`、`context_high_water`。
- `CallDetail`：`summary: CallSummary`、`provider_call_id`、`arguments`、`concurrency`、`result_id`、`agent_id`。
- `ArtifactDocument`：`artifact_id`、`producer_call_id`、`sha256`、`byte_length`、`media_type`、`created_at`。它是元数据，不是 Artifact 下载响应。

`ResultDocument.artifact_ids` 是前端定位 Artifact 的唯一业务引用。前端通过 ART-01 的 GET 响应头读取下载元数据，不依赖独立的 Artifact metadata Route。

Runtime Snapshot 的固定数组为 `tasks`、`agents`、`agent_sessions`、`pending_messages`、`runs`、`steps`、`model_attempts`、`partitions`、`calls`、`attention`、`capability_assignments` 和 `loaded_capabilities`。Snapshot 还包含 `state_revision`、`instance_epoch`、三个 digest、`generated_at` 和 `access_contract`。

### 3.2 完整 Query、Path 和 Header 定义

以下定义覆盖当前 Route 和新增需求 Route 的分页、过滤、CAS、事件和 Artifact 输入。HTTP Header 名称按 HTTP 规则不区分大小写。表中的 TypeScript 名称是 `contracts-types` 的逻辑名称，不表示 facet 可以在运行时导入 `lens-core` 源码。

```ts
interface PageQuery {
  limit?: number;
  cursor?: string;
}

interface CapabilityCatalogPageQuery extends PageQuery {
  kind?: 'skill' | 'lsp' | 'tool' | 'function' | 'mcp' | 'command';
  query?: string;
}

interface ContextOverrideTargetPageQuery extends PageQuery {
  turn_group_id: Id;
  target_kind?: 'turn_group' | 'context_item' | 'message_part' | 'call';
}

interface TaskPageQuery extends PageQuery {
  archive?: 'active' | 'archived' | 'all';
}

interface TaskAgentPageQuery extends PageQuery {
  parent_agent_id?: Id;
}

interface AgentCapabilityPageQuery extends PageQuery {
  view?: 'assigned' | 'loaded' | 'catalog';
}

interface RunPageQuery extends PageQuery {
  status?: RunStatus;
}

interface ModelAttemptPageQuery extends PageQuery {
  kind?: 'agent' | 'compaction';
}

interface ModelAttemptGetQuery {
  diagnostics?: boolean;
}

interface ContextPageQuery extends PageQuery {
  direction?: 'forward' | 'backward';
}

interface CallPageQuery extends PageQuery {
  source?: 'user' | 'llm';
  state?: CallState;
}

// 用于已注册的 CORE-09。
interface RunTimelineQuery {
  step_limit?: number;
  step_cursor?: string;
  call_limit?: number;
  call_cursor?: string;
  include_calls?: boolean;
}

// 用于已注册的 CORE-16。
interface TurnGroupPageQuery extends PageQuery {
  direction?: 'forward' | 'backward';
}

interface ExpectedRevisionQuery {
  expected_revision: string;
}

interface IdempotencyHeaders {
  'idempotency-key': string;
}

interface ArtifactHeaders {
  range?: string;
}

interface EventHeaders {
  'last-event-id'?: string;
}
```

Query、Header 和 path 的固定约束如下：

- `limit` 默认值为 `100`，有效范围为 `1..500`。服务端可以按配置把最大值设为更小值。
- `cursor` 是 1 至 4096 个字符的 opaque Base64URL 值。它绑定 Route、过滤条件、稳定排序键和 `collection_revision`。前端不得解析、修改、跨 Route 复用或持久化 cursor。
- `archive` 默认 `active`。Agent Capability `view` 默认 `assigned`。Context `direction` 默认 `backward`。ModelAttempt `diagnostics` 默认 `false`。
- `CapabilityCatalogPageQuery.query` 长度为 1 至 256。Server 使用 ASCII 大小写转换和 token rank，不使用 locale collation。
- `turn_group_id`、`parent_agent_id` 和所有 path ID 使用 `OpaqueIdSchema`。Query 名称、重复参数、空值、未知参数和前后空白都返回 `400 SCHEMA_INVALID`。
- `ExpectedRevisionQuery` 只用于 DELETE。`expected_revision` 在 Query 中是匹配 `^(0|[1-9][0-9]*)$`、长度最多 16 的字符串；客户端校验后再按整数语义处理。其他写操作把 expected revision 放在 JSON body 中，Revision 是 `0..Number.MAX_SAFE_INTEGER` 的整数。
- `Idempotency-Key` 对 Message、Direct Call、Subagent 创建、Subagent 单播和 Subagent 广播必填。它必须只出现一次，值不执行 trim，长度为 1 至 128，并匹配 `[A-Za-z0-9._:-]`。
- `EventHeaders.last-event-id` 只用于校验 Header，不触发 SSE replay。重复 Header 返回 `400 SCHEMA_INVALID`。
- Artifact `Range` 只允许一个 bytes range。多值或不可满足的 Range 返回 `416 RANGE_NOT_SATISFIABLE`。
- `RunTimelineQuery` 的 `step_limit` 和 `call_limit` 使用与 `limit` 相同的范围。`step_cursor` 只绑定 Step 集合，`call_cursor` 只绑定 Call 集合。`include_calls` 的 HTTP 值是小写 `true|false`，省略时按 `true` 处理；值为 `false` 时响应的 `calls` 为 `null`。

### 3.3 目标增量 API 的请求和聚合类型

下列类型用于第 9 节已采用的增量 Route。后端修改路径或字段时，必须同步这些定义、错误映射和验收测试。

```ts
interface RunDetail {
  run: RunSummary;
  agent_id: Id;
  session: SessionSummary;
  active_step_id: Id | null;
  error: { code: string; message: string } | null;
  state_revision: string;
}

interface StepDetail {
  step: StepHistorySummary;
  run: RunSummary;
  attempts: ModelAttemptSummary[];
  partitions: PartitionSummary[];
  calls: CallSummary[];
  goal_message_ids: Id[];
  assistant_message_id: Id | null;
  stream_closed: boolean;
  error: { code: string; message: string } | null;
  state_revision: string;
}

interface RunTimeline {
  run: RunDetail;
  steps: Page<StepDetail>;
  current_attempts: ModelAttemptSummary[];
  calls: Page<CallSummary> | null;
  state_revision: string;
}

interface ContextItemBatchRequest {
  context_item_ids: Id[];
}

interface MessageBatchRequest {
  message_ids: Id[];
}

interface ResultBatchRequest {
  result_ids: Id[];
}

interface CallBatchRequest {
  call_ids: Id[];
}

interface SubagentCreateRequest {
  name: ShortText;
  fork_context: 'full' | 'compact' | 'none';
  model_reference?: ModelRef;
  model_reasoning_effort?: Identifier;
  initial_prompt?: Text;
  initial_message?: Text;
}

interface SubagentMessageRequest {
  target_agent_id: Id;
  message: Text;
}

interface SubagentBroadcastRequest {
  message: Text;
}

interface SubagentCreateResponse {
  agent: AgentSummary;
  session: SessionSummary;
  run: RunSummary;
  requested_fork_context: 'full' | 'compact' | 'none';
  effective_fork_context: 'full' | 'compact' | 'none';
  source_context_revision: Revision | null;
}

interface SubagentMessageResponse {
  message: MessageDocument;
  pending_message: PendingMessageSummary;
  run: RunSummary | null;
}

interface SubagentBroadcastResponse {
  delivered: number;
  targets: Array<{
    agent_id: Id;
    message_id: Id;
    pending_message_id: Id;
  }>;
}

interface AgentCapabilityDetail extends CapabilityDetail {
  assignment: CapabilityAssignmentSummary | null;
  loaded: LoadedCapabilitySummary | null;
}

interface RuntimeOperations {
  scheduler: unknown;
  recovery: unknown;
  active_attempt_ids: Id[];
  active_call_ids: Id[];
  unconfirmed_attempt_ids: Id[];
  unconfirmed_call_ids: Id[];
  maintenance: unknown;
}

interface RuntimeStorageStats {
  database: {
    size_bytes: string;
    entity_counts: Record<string, string>;
  };
  artifacts: {
    file_count: string;
    referenced_count: string;
    pending_count: string;
    bytes: string;
  };
  retention: unknown;
}
```

### 3.4 当前 Route 的响应定义

下列响应类型是当前已注册 Route 的公共名称。它们必须进入 `contracts-types`。`SuccessEnvelope<T>` 和 `ErrorEnvelope` 仍由第 2.4 节定义，Route 表中的 `200`、`201` 和 `202` 指 Envelope 内的 `data`。

```ts
interface LiveResponse {
  status: 'live';
  instance_epoch: Id;
}

interface ReadyResponse {
  status: 'ready';
  state_revision: string;
  metadata_revision: string;
  config_digest: Digest;
  pair_digest: Digest;
  runtime_contract_digest: Digest;
  pending_restart: string[];
  access_contract: AccessContractSummary;
}

interface TaskDetail {
  task: TaskSummary;
  root_agent_count: number;
  total_agent_count: number;
  active_run_count: number;
}

interface AgentDetail {
  agent: AgentSummary;
  session: AgentSessionRuntimeSummary;
  active_run: RunSummary | null;
}

interface EnqueueMessageResponse {
  message_id: Id;
  pending_seq: number;
  run_id: Id;
}

interface AgentCapabilityState {
  agent_id: Id;
  agent_revision: Revision;
  assignment_digest: Digest;
  catalog_digest: Digest;
  assigned_count: number;
  loaded_count: number;
}

interface ModelAttemptDetail {
  summary: ModelAttemptSummary;
  context_revision: Revision;
  context_high_water: number;
  preparation_metadata_version: 1 | 2;
  source_digest: Digest | null;
  profile_id: string | null;
  profile_version: number | null;
  profile_digest: Digest | null;
  input_digest: Digest;
  provider_request_digest: Digest | null;
  preparation_digest: Digest | null;
  context_projection_digest: Digest;
  context_budget_plan: Record<string, unknown>;
  preparation_metadata: Record<string, unknown> | null;
  schema_manifest_digest: Digest | null;
  tool_order_digest: Digest | null;
  prompt_prefix_manifest: Array<Record<string, unknown>>;
  provider_cache: Record<string, unknown> | null;
  schema_entries: Array<Record<string, unknown>>;
  output: Record<string, unknown> | null;
}

interface ContextRevisionResponse {
  session_id: Id;
  context_revision: Revision;
  context_high_water: number;
}

interface ContextSourceMetadata {
  id: Id;
  version: string;
  input_digest: Digest;
  output_digest: Digest;
}

interface ContextBuildProfileMetadata {
  id: string;
  version: number;
  digest: Digest;
}

interface ContextBuildPreview {
  target_model_reference: string;
  profile: ContextBuildProfileMetadata;
  session_id: Id;
  context_revision: Revision;
  context_high_water: number;
  pending_seq_high_water: number;
  config_digest: Digest;
  registry_digest: Digest;
  context_source: ContextSourceMetadata;
  budget_verified: boolean;
  budget_decision: 'proceed' | 'project' | 'compact' | 'reject';
  budget_plan: ContextBudgetPlanDocument;
  provider_neutral_segments: Array<Record<string, unknown>>;
  source_map: Array<Record<string, unknown>>;
  projection_decisions: Array<Record<string, unknown>>;
  context_source_map: Array<Record<string, unknown>>;
  diagnostics: Array<Record<string, unknown>>;
}

interface CompactionResponse {
  changed: boolean;
  operation_id: Id | null;
  model_attempt: ModelAttemptSummary | null;
  context: ContextRevisionResponse;
}

interface ContextBudgetPlanDocument {
  decision: 'proceed' | 'project' | 'compact' | 'reject';
  budget_verified: boolean;
  context_window_tokens: number | null;
  output_reserve_tokens: number;
  safety_margin_tokens: number;
  available_input_tokens: number | null;
  effective_context_tokens: number | null;
  stage_summary: Record<'tool_result_budget' | 'snip' | 'microcompact' | 'context_collapse', number>;
  diagnostic: string;
}

interface ResourceClaimDocument {
  key: string;
  access: ResourceAccess;
}

interface CallDetail {
  summary: CallSummary;
  provider_call_id: string | null;
  parent_call_id: Id | null;
  arguments: Record<string, unknown> | null;
  concurrency: { safe: boolean; claims: ResourceClaimDocument[]; reason: string };
  user_prompt: UserQuestionPrompt | null;
  result_id: Id | null;
  agent_id: Id | null;
  aggregate_session_id: Id | null;
}

interface UserQuestionPrompt {
  version: 'user-question-v1';
  kind: 'ask_user' | 'policy_approval';
  question: string;
  options?: Array<{label: string; value: string; description?: string}>;
  allowFreeform: boolean;
  multiSelect: boolean;
}

interface CallDecisionResponse {
  call: CallSummary;
  result: ResultDocument | null;
}
```

### 3.5 当前 Route 请求与辅助类型

以下类型把当前已注册 Route 的 Body、Query 和 Header 位置显式化。字符串别名只表达逻辑类型；实际长度、字符集、UTF-8 byte 上限、枚举、未知字段和 `null` 规则仍以第 2.5.1 节的 Schema 为准。

```ts
type Text = string;
type ShortText = string;
type ModelRef = string;
type Identifier = string;
type ProjectionStage = 'tool_result_budget' | 'snip' | 'microcompact' | 'context_collapse';

interface ProjectBrowseResult {
  allowed_parent_dir: string;
  relative_path: string;
  entries: Array<{name: string; is_directory: boolean}>;
}

interface PutConfigRequest {
  content: string;
  expected_file_digest: Digest;
}

interface CreateTaskRequest {
  title: ShortText;
}

interface CreateAgentRequest {
  name: ShortText;
  workspace_id?: Id;
  model_reference?: ModelRef;
  model_reasoning_effort?: Identifier;
  policy_preset?: ShortText;
  initial_prompt?: Text;
}

interface EnqueueMessageRequest {
  text: Text;
}

interface ArchiveTaskRequest {
  expected_revision: Revision;
  purge_after?: Rfc3339Utc | null;
}

interface RestoreTaskRequest {
  expected_revision: Revision;
}

interface RetryRunRequest {
  failed_run_id: Id;
  expected_failed_run_revision: Revision;
}

interface CancelRunRequest {
  run_id: Id;
  expected_revision: Revision;
}

interface CapabilitySelectionRequest {
  capability_ids: Id[];
  expected_agent_revision: Revision;
}

interface EditContextRequest {
  expected_revision: Revision;
  body_text: Text;
}

interface CreateOverrideRequest {
  agent_id: Id;
  turn_group_id: Id;
  target_kind: 'turn_group' | 'context_item' | 'message_part' | 'call';
  target_key: Id;
  mode: 'replace' | 'append_note';
  body_text: Text;
  source_digest: Digest;
  expected_context_revision: Revision;
}

interface UpdateOverrideRequest {
  mode: 'replace' | 'append_note';
  body_text: Text;
  expected_revision: Revision;
}

interface SetVisibilityRequest {
  turn_group_ids: Id[];
  visible: boolean;
  expected_context_revision: Revision;
}

interface ReorderContextRequest {
  ordered_turn_group_ids: Id[];
  expected_context_revision: Revision;
}

interface CompactContextRequest {
  expected_context_revision: Revision;
  pivot_turn_group_id?: Id;
}

interface ResetProjectionRequest {
  expected_context_revision: Revision;
  stages?: ProjectionStage[];
}

interface ForkContextRequest {
  through_turn_group_id: Id;
  expected_context_revision: Revision;
  name: ShortText;
  model_reference?: ModelRef;
  model_reasoning_effort?: Identifier;
}

interface ContextOverrideSourceRef {
  source_kind: 'turn_group' | 'context_item' | 'message' | 'message_part' | 'call' | 'result' | 'artifact';
  source_id: Id;
  part_id: Id | null;
  read_route: string;
  revision: Revision | null;
  fact_digest: Digest;
}

interface ContextOverrideTarget {
  agent_id: Id;
  session_id: Id;
  context_revision: Revision;
  turn_group_id: Id;
  target_kind: 'turn_group' | 'context_item' | 'message_part' | 'call';
  target_key: Id;
  source_digest: Digest;
  source_refs: ContextOverrideSourceRef[];
  overlapping_override_ids: Id[];
  can_create: boolean;
}

interface CreateDirectCallRequest {
  capability_id: Id;
  arguments: Record<string, unknown>;
}

interface DecideCallRequest {
  expected_revision: Revision;
}

interface IncludeResultRequest {
  agent_id: Id;
  expected_context_revision: Revision;
}

interface ArtifactDocument {
  artifact_id: Id;
  producer_call_id: Id | null;
  sha256: string;
  byte_length: number;
  media_type: string;
  created_at: Rfc3339Utc;
}
```

## 4. API 索引

下表列出所有显式 Route。`GET/HEAD` 表示 Server 可能由 Fastify 派生 HEAD。facet 只实现 GET。

| ID | 方法和路径 | 分类 |
|---|---|---|
| H-01 | `GET/HEAD /health/live` | Health |
| H-02 | `GET/HEAD /health/ready` | Health |
| RT-01 | `GET/HEAD /api/v1/snapshot` | Runtime |
| RT-02 | `GET/HEAD /api/v1/events` | SSE |
| CFG-01 | `GET/HEAD /api/v1/config` | Config |
| CFG-03 | `PUT /api/v1/config` | Config |
| CAP-01 | `GET/HEAD /api/v1/capabilities` | Capability Catalog |
| TASK-01 | `GET/HEAD /api/v1/tasks` | Task |
| TASK-02 | `POST /api/v1/tasks` | Task |
| TASK-03 | `GET/HEAD /api/v1/tasks/:task_id` | Task |
| TASK-04 | `GET/HEAD /api/v1/tasks/:task_id/agents` | Task |
| TASK-05 | `POST /api/v1/tasks/:task_id/agents` | Task |
| CORE-24 | `PATCH /api/v1/tasks/:task_id` | Task |
| TASK-06 | `POST /api/v1/tasks/:task_id/archive` | Task |
| TASK-07 | `POST /api/v1/tasks/:task_id/restore` | Task |
| TASK-08 | `DELETE /api/v1/tasks/:task_id` | Task |
| AG-01 | `GET/HEAD /api/v1/agents/:agent_id` | Agent |
| AG-02 | `POST /api/v1/agents/:agent_id/messages` | Message |
| AG-03 | `POST /api/v1/agents/:agent_id/cancel` | Agent |
| AG-04 | `POST /api/v1/agents/:agent_id/retry` | Agent |
| CORE-25 | `PATCH /api/v1/agents/:agent_id` | Agent |
| MSG-01 | `GET/HEAD /api/v1/messages/:message_id` | Message |
| MSG-02 | `GET/HEAD /api/v1/pending-messages/:pending_message_id` | Message |
| CORE-26 | `GET/HEAD /api/v1/agents/:agent_id/pending-messages` | Message |
| CORE-27 | `PATCH /api/v1/pending-messages/:pending_message_id` | Message |
| CORE-28 | `DELETE /api/v1/pending-messages/:pending_message_id` | Message |
| CORE-29 | `POST /api/v1/agents/:agent_id/pending-messages/reorder` | Message |
| AG-05 | `GET/HEAD /api/v1/agents/:agent_id/capabilities` | Capability Assignment |
| AG-06 | `POST /api/v1/agents/:agent_id/capabilities/refresh` | Capability Assignment |
| AG-07 | `POST /api/v1/agents/:agent_id/capabilities/load` | Capability Assignment |
| AG-08 | `POST /api/v1/agents/:agent_id/capabilities/unload` | Capability Assignment |
| HIST-01 | `GET/HEAD /api/v1/agents/:agent_id/runs` | Run History |
| HIST-02 | `GET/HEAD /api/v1/runs/:run_id/steps` | Step History |
| HIST-03 | `GET/HEAD /api/v1/agents/:agent_id/model-attempts` | Attempt History |
| HIST-04 | `GET/HEAD /api/v1/steps/:step_id/model-attempts` | Attempt History |
| HIST-05 | `GET/HEAD /api/v1/steps/:step_id/partitions` | Partition History |
| HIST-06 | `GET/HEAD /api/v1/steps/:step_id/calls` | Call History |
| HIST-07 | `GET/HEAD /api/v1/model-attempts/:attempt_id` | Attempt Detail |
| CTX-01 | `GET/HEAD /api/v1/agents/:agent_id/context` | Context |
| CTX-02 | `PATCH /api/v1/context/:context_item_id` | Context |
| CTX-03 | `GET/HEAD /api/v1/agents/:agent_id/context/override-targets` | Context |
| CTX-04 | `GET/HEAD /api/v1/agents/:agent_id/context-overrides` | Context |
| CTX-05 | `POST /api/v1/context-overrides` | Context |
| CTX-06 | `GET/HEAD /api/v1/context-overrides/:context_override_id` | Context |
| CTX-07 | `PUT /api/v1/context-overrides/:context_override_id` | Context |
| CTX-08 | `DELETE /api/v1/context-overrides/:context_override_id` | Context |
| CTX-09 | `POST /api/v1/agents/:agent_id/context/visibility` | Context |
| CTX-10 | `POST /api/v1/agents/:agent_id/context/reorder` | Context |
| CTX-11 | `POST /api/v1/agents/:agent_id/context/projection/reset` | Context |
| CTX-12 | `POST /api/v1/agents/:agent_id/context/preview` | Context |
| CTX-13 | `POST /api/v1/agents/:agent_id/context/compact` | Context |
| CTX-14 | `POST /api/v1/agents/:agent_id/context/fork` | Context |
| CALL-01 | `GET/HEAD /api/v1/calls` | Call |
| CALL-02 | `POST /api/v1/calls` | Direct Call |
| CALL-03 | `GET/HEAD /api/v1/calls/:call_id` | Call |
| CALL-04 | `POST /api/v1/calls/:call_id/approve` | Call |
| CALL-05 | `POST /api/v1/calls/:call_id/reject` | Call |
| CALL-06 | `POST /api/v1/calls/:call_id/cancel` | Call |
| CALL-07 | `POST /api/v1/calls/:call_id/answer` | Call |
| RES-01 | `GET/HEAD /api/v1/results/:result_id` | Result |
| RES-02 | `POST /api/v1/results/:result_id/include` | Result |
| ART-01 | `GET/HEAD /api/v1/artifacts/:artifact_id` | Artifact |

Route 注册证据位于 `apps/server/src/http/server.ts:249-1103`。Fastify 派生 HEAD 的行为来自锁定版本的默认配置，真实 Wire 行为仍待运行验证。

### 4.1 已采用的完整 Lens 增量索引

以下 Route 已在 `lens-core/apps/server/src/http/server.ts` 注册。Pair 管理 Route 不在此表中，因为 Pair 管理 API 的缺失是刻意设计。

| ID | 方法和路径 | 能力 |
|---|---|---|
| CORE-01 | `GET /api/v1/context/:context_item_id` | Context Item detail |
| CORE-02 | `GET /api/v1/runs/:run_id` | Run detail |
| CORE-03 | `GET /api/v1/steps/:step_id` | Step detail |
| CORE-04 | `GET /api/v1/steps/:step_id/output` | 已提交或部分 ModelAttempt 输出快照 |
| CORE-05 | `POST /api/v1/context-items/batch` | Context Item 批量读取 |
| CORE-06 | `POST /api/v1/messages/batch` | Message 批量读取 |
| CORE-07 | `POST /api/v1/results/batch` | Result 批量读取 |
| CORE-08 | `POST /api/v1/calls/batch` | Call 批量读取 |
| CORE-09 | `GET /api/v1/runs/:run_id/timeline` | Run、Step、当前 Attempt 和 Call 聚合读取 |
| CORE-10 | `POST /api/v1/agents/:agent_id/subagents` | 创建 Subagent |
| CORE-11 | `POST /api/v1/agents/:agent_id/subagent-messages` | 向单个 Subagent 发送消息 |
| CORE-12 | `POST /api/v1/agents/:agent_id/subagent-broadcasts` | Parent/Children/Siblings 广播 |
| CORE-13 | `GET /api/v1/capabilities/:capability_id` | Capability 全局 detail |
| CORE-14 | `GET /api/v1/agents/:agent_id/capabilities/:capability_id` | Agent assignment 范围的 Capability detail |
| CORE-15 | `GET /api/v1/config/options` | Model、Role、Policy 和 Profile 选择项 |
| CORE-16 | `GET /api/v1/agents/:agent_id/context/turn-groups` | TurnGroup detail 和锁定边界 |
| CORE-17 | `GET /api/v1/agents/:agent_id/context/projection/decisions` | Projection Decision 读取 |
| CORE-18 | `GET /api/v1/steps/:step_id/goal` | Step Goal 读取 |
| CORE-19 | `GET /api/v1/runtime/diagnostics` | 就绪、摘要和合同诊断 |
| CORE-20 | `GET /api/v1/runtime/operations` | Scheduler、Recovery、Attempt 和 Call 运行摘要 |
| CORE-21 | `GET /api/v1/runtime/storage` | SQLite、Artifact 和维护统计 |
| CORE-22 | `GET /api/v1/runtime/logs` | 结构化 Server log 分页 |
| CORE-23 | `GET /api/v1/runtime/agent-ops` | AgentOps 生命周期记录分页 |
| CORE-30 | `GET /api/v1/sessions/:session_id/timeline` | 聚合 Session Message timeline |
| CORE-31 | `GET /api/v1/artifacts` | Artifact metadata 分页 |
| CORE-32 | `GET /api/v1/artifacts/:artifact_id/metadata` | Artifact metadata detail |
| CORE-33 | `GET /api/v1/openapi.json` | 未包装的 OpenAPI 3.1 document |
| CORE-34 | `GET /api/v1/runtime/metrics` | 未包装的 Prometheus text exposition |
| CORE-35 | `GET /api/v1/runtime/traces` | HTTP trace 分页 |

`CALL-07` 是重新核对当前 `lens-core` 后补入原清单的显式 Route；`CORE-24..CORE-35` 是当前基线新增的 Task/Agent/PendingMessage、Session timeline、Artifact metadata 和 Runtime observability Route。

### 4.2 完整清单闭包

以下两张表构成 facet 的完整 HTTP 目标清单。客户端不得调用不在清单中的 `/api/v1` Route。

| 清单 | ID 范围 | 数量 | 合同位置 |
|---|---|---:|---|
| 已注册基础与领域 Route | H-01 至 H-02、RT-01 至 RT-02、CFG-01 至 CFG-03、CAP-01、PRJ-01 至 PRJ-11、WSP-01 至 WSP-05、TASK-01 至 TASK-08、SES-01 至 SES-09、AG-01 至 AG-08、MSG-01 至 MSG-02、HIST-01 至 HIST-07、CTX-01 至 CTX-14、CALL-01 至 CALL-07、RES-01 至 RES-02、ART-01 | 82 | 第 4 节 API 索引和第 5 节 Route 详细需求 |
| 已注册增量 Route | CORE-01 至 CORE-35 | 35 | 第 4.1 节和第 9 节 |
| 已注册 Maintenance Route | MAINT-01 | 1 | 第 9.4 节 |
| **前端目标 Catalog** | **以上三组的并集** | **118 条已注册 Route** | **第 1.4 节和第 8 节页面映射** |

Pair 管理、通用 operation status/abort、SSE replay、Recovery/shutdown 写操作和内部派生对象直接读写当前作为后续候选需求登记在 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md) 中。Artifact metadata 已由 `CORE-31`/`CORE-32` 采用；增加其他能力时，必须更新 Level 2、本文清单和对应验收合同。

## 5. Route 详细需求

以下表格中的普通 JSON 成功响应都使用 `SuccessEnvelope<T>`。除非另有说明，所有普通 JSON Route 还继承第 2 节的身份、Schema、body limit、错误和 correlation ID 合同。

### 5.1 Health、Runtime、Config 和 Capability Catalog

| ID | 请求 | 成功响应 | 错误、revision、幂等和副作用 |
|---|---|---|---|
| H-01 | `GET /health/live`。无 Query、Body 或身份。 | `200 SuccessEnvelope<{status:'live'; instance_epoch:string}>`。 | 只读。组件未 ready 时仍可返回 live。前端用它检测进程存活。 |
| H-02 | `GET /health/ready`。无 Query、Body 或身份。 | full mode 返回 `200 SuccessEnvelope<{status:'ready'; state_revision:string; metadata_revision:string; config_digest:Digest; pair_digest:Digest; runtime_contract_digest:Digest; pending_restart:string[]; access_contract:{provider:'core';mode:'device_allowlist';compatibility_deviations:string[]}}>`。 | health-only 返回 `503`，错误可能为 `STARTUP_PENDING`、`PAIR_FILE_INVALID`、`MIGRATION_FAILED`、`STORE_UNAVAILABLE`、`RECOVERY_INCOMPLETE`、`ADAPTER_INCOMPATIBLE`、`CONFIG_INVALID` 或 `INTERNAL_ERROR`。只读。 |
| RT-01 | `GET /api/v1/snapshot`。无 Query 或 Body。 | `200 SuccessEnvelope<RuntimeSnapshot>`。返回当前未归档运行时实体和三个 digest。 | `413 SNAPSHOT_TOO_LARGE`。读取不截断。Snapshot 由 Store transaction 和 metadata mutex 保护。 |
| RT-02 | `GET /api/v1/events`。Query 必须为空。可选 Header `Last-Event-ID`，最多出现一次。 | 建连成功返回 `200 text/event-stream; charset=utf-8`，不使用 Envelope。 | 建连前错误使用 ErrorEnvelope。`Last-Event-ID` 只校验，不参与 replay。前端不得调用派生 HEAD。 |
| CFG-01 | `GET /api/v1/config`。无 Query 或 Body。 | `200 SuccessEnvelope<ConfigDocument>`。包括 `content`、`content_omitted`、`file_size_bytes`、`file_digest`、`active_config_digest`、`file_valid`、`validation_errors`、`applied_hot` 和 `pending_restart`。 | 只读。大于 2 MiB 的磁盘候选可能返回 `content:null`。 |
| CFG-02 | `POST /api/v1/config/validate`。Body `{content:string}`。 | `200 SuccessEnvelope<{valid:boolean; normalized_digest:Digest\|null; errors:SchemaIssue[]}>`。 | 只在内存中验证 JSONC、Schema 和语义；不写文件，不改变 metadata revision。 |
| CFG-03 | `PUT /api/v1/config`。Body `{content:string; expected_file_digest:Digest}`。 | `200 SuccessEnvelope<ConfigDocument>`。 | 先执行 JSONC、Schema 和语义校验；失败返回 `422 CONFIG_INVALID` 且不得写文件。成功后使用文件 digest CAS 和原子写入，并更新 metadata revision；部分配置只进入 `pending_restart`。没有 Idempotency-Key。 |
| CAP-01 | `GET /api/v1/capabilities`。Query `limit?`、`cursor?`、`kind?:'skill'\|'lsp'\|'tool'\|'function'\|'mcp'\|'command'`、`query?:string`，query 为 1 至 256 字符。 | `200 SuccessEnvelope<Page<CapabilityCatalogEntry>>`。排序 key 为 rank、kind、capability ID、definition version。集合 revision 是 Registry digest。 | `400 PAGE_CURSOR_INVALID`、`409 PAGE_REVISION_CONFLICT`。查询只读。空白 query 的语义错误可能返回 `422`，具体行为待运行验证。 |

### 5.2 Project 和 Session

| ID | 请求 | 成功响应 | 错误、revision、幂等和副作用 |
|---|---|---|---|
| PRJ-01 | `GET /api/v1/projects`。Query 使用通用分页字段和 `archive?:'active'|'archived'|'all'`。 | `200 SuccessEnvelope<Page<ProjectSummary>>`。 | `PAGE_CURSOR_INVALID`、`PAGE_REVISION_CONFLICT`。只读。 |
| PRJ-02 | `POST /api/v1/projects`。Body `{name:ShortText; workspace_paths:string[]; create_if_missing?:boolean}`。`workspace_paths` 包含 1 至 128 个实际操作系统文件夹路径。 | `201 SuccessEnvelope<ProjectSummary>`。 | Executor 在写入前校验路径位于 allowed parent 内、解析真实路径并按需创建缺失目录；创建 Project 及其默认 Workspace。错误包括 `SCHEMA_INVALID`、`CALL_ARGUMENTS_INVALID`、`CLIENT_UNVERIFIED` 或存储错误。 |
| PRJ-03 | `GET /api/v1/projects/:project_id`。无 Query 或 Body。 | `200 SuccessEnvelope<ProjectDetail>`。 | `404 PROJECT_NOT_FOUND`。只读。 |
| PRJ-04 | `PATCH /api/v1/projects/:project_id`。Body `{name:ShortText; expected_revision:Revision}`。 | `200 SuccessEnvelope<ProjectSummary>`。 | `404 PROJECT_NOT_FOUND`、`409 REVISION_CONFLICT`。使用 Project revision CAS。 |
| PRJ-05 | `POST /api/v1/projects/:project_id/archive`。Body `{expected_revision:Revision}`。 | `200 SuccessEnvelope<ProjectSummary>`。 | `404 PROJECT_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 PROJECT_NOT_ARCHIVABLE` 或 `409 PROJECT_ARCHIVED`。 |
| PRJ-06 | `POST /api/v1/projects/:project_id/restore`。Body `{expected_revision:Revision}`。 | `200 SuccessEnvelope<ProjectSummary>`。 | `404 PROJECT_NOT_FOUND`、`409 REVISION_CONFLICT`。 |
| PRJ-07 | `GET /api/v1/projects/:project_id/tasks`。Query使用通用分页字段和 `archive`。 | `200 SuccessEnvelope<Page<TaskSummary>>`。每个 Task 带 `project_id`。 | `404 PROJECT_NOT_FOUND`、分页错误。只读。 |
| PRJ-08 | `POST /api/v1/projects/:project_id/tasks`。Body `{title:TaskTitle}`。 | `201 SuccessEnvelope<TaskSummary>`。 | `404 PROJECT_NOT_FOUND`、`409 PROJECT_ARCHIVED`、`SCHEMA_INVALID`。Task 和 Project 归属在同一写边界确认。 |
| PRJ-09 | `GET /api/v1/projects/browse`。Query `{path?:string}`，`path` 相对 Executor allowed parent。 | `200 SuccessEnvelope<ProjectBrowseResult>`，返回 allowed parent、规范化相对路径和直接子目录。 | 只列目录，不读取文件；越出 allowed parent 返回 `422 CALL_ARGUMENTS_INVALID`。该 Route 在 Project 创建前可用，不依赖 Active Project Store。 |
| PRJ-10 | `POST /api/v1/projects/browse/open`。Body `{path?:string}`。 | `200 SuccessEnvelope<{opened_path:string; platform:string}>`。 | 在 Core/Executor 主机的原生文件管理器打开目录；无桌面会话时返回真实错误。 |
| PRJ-11 | `POST /api/v1/projects/choose-folder`。Body `{}`。 | `200 SuccessEnvelope<{cancelled:boolean; chosen_path:string; platform:string}>`。 | 原生目录选择是 Project 表单的辅助操作。显式取消或超时返回 `cancelled:true`；客户端显示非错误状态，不得静默无响应。 |
| WSP-01 | `GET /api/v1/projects/:project_id/workspaces`。Query 使用通用分页字段。 | `200 SuccessEnvelope<Page<WorkspaceSummary>>`。 | `404 PROJECT_NOT_FOUND`、分页错误。按稳定创建顺序返回 Project-owned Workspace。 |
| WSP-02 | `POST /api/v1/projects/:project_id/workspaces`。Body `{name; paths; is_default?; create_if_missing?}`。 | `201 SuccessEnvelope<WorkspaceSummary>`。 | Executor 先校验并解析 1 至 128 个目录；Project 必须存在且未归档。切换默认值前检查旧默认 Workspace 是否空闲。 |
| WSP-03 | `GET /api/v1/projects/:project_id/workspaces/:workspace_id`。 | `200 SuccessEnvelope<WorkspaceSummary>`。 | `404 PROJECT_NOT_FOUND` 或 `WORKSPACE_NOT_FOUND`；路径和 Workspace 必须属于同一 Project。 |
| WSP-04 | `PATCH /api/v1/projects/:project_id/workspaces/:workspace_id`。Body `{name; paths; expected_revision; create_if_missing?}`。 | `200 SuccessEnvelope<WorkspaceSummary>`。 | 使用 Workspace revision CAS；Executor 校验路径后写入。错误包括 `REVISION_CONFLICT`、`WORKSPACE_NOT_FOUND` 和路径错误。 |
| WSP-05 | `DELETE /api/v1/projects/:project_id/workspaces/:workspace_id?expected_revision=<decimal>`。 | `200 SuccessEnvelope<{workspace_id; project_id; deleted:true}>`。 | 默认 Workspace、Agent 绑定或历史 Direct Call 引用都会返回 `409 WORKSPACE_NOT_DELETABLE`；删除只移除定义，不删除操作系统文件夹。 |
| SES-01 | `GET /api/v1/tasks/:task_id/sessions`。Query 使用通用分页字段和 `archive`。 | `200 SuccessEnvelope<Page<SessionSummary>>`。排序稳定，直接用于左侧 Session 节点。 | `404 TASK_NOT_FOUND`、分页错误。只读。 |
| SES-02 | `POST /api/v1/tasks/:task_id/sessions`。Body `{title; workspace_id?; model_reference?; model_reasoning_effort?; policy_preset?; initial_prompt?; initial_message?}`。`workspace_id` 必须属于 Task 的 Project；缺失时由 Server 解析默认 Workspace。省略模型、reasoning effort 或 policy 时使用 `roles.agent` 默认值。 | `201 SuccessEnvelope<SessionCreateResponse>`。原子返回 Session、绑定 Workspace 的 Root Agent、Assignment、AgentSession 和 Run；`initial_message` 非空时在同一事务写入 user Message 和 PendingMessage。 | `404 TASK_NOT_FOUND`、`404 WORKSPACE_NOT_FOUND`、`409 TASK_ARCHIVED`、`409 POLICY_PRESET_MISSING`、模型选择错误或 `SCHEMA_INVALID`。提交 `initial_message` 后客户端不得再通过 AG-02 重复发送首条消息；commit 后由 Server kick Root Agent。 |
| SES-03 | `GET /api/v1/sessions/:session_id`。无 Query 或 Body。 | `200 SuccessEnvelope<SessionDetail>`。包括 Session、Root Agent、Runtime、active Run 和 `state_revision`。 | `404 SESSION_NOT_FOUND`。只读。 |
| SES-04 | `PATCH /api/v1/sessions/:session_id`。Body `{title:ShortText; expected_revision:Revision}`。 | `200 SuccessEnvelope<SessionSummary>`。 | `404 SESSION_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 SESSION_ARCHIVED`。 |
| SES-05 | `POST /api/v1/sessions/:session_id/archive`。Body `{expected_revision:Revision}`。 | `200 SuccessEnvelope<SessionSummary>`。 | `404 SESSION_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 SESSION_NOT_ARCHIVABLE`、`409 SESSION_ARCHIVED`。 |
| SES-06 | `POST /api/v1/sessions/:session_id/restore`。Body `{expected_revision:Revision}`。 | `200 SuccessEnvelope<SessionSummary>`。 | `404 SESSION_NOT_FOUND`、`409 REVISION_CONFLICT`。 |
| SES-07 | `GET /api/v1/sessions/:session_id/snapshot`。无 Query 或 Body。 | `200 SuccessEnvelope<SessionSnapshot>`。返回受 `maxRuntimeEntities` 限制的 Session 实体摘要和 `state_revision`。 | `404 SESSION_NOT_FOUND`、`413 SNAPSHOT_TOO_LARGE` 或存储错误。只读。 |
| SES-08 | `GET /api/v1/sessions/:session_id/agents`。Query 使用通用分页字段。 | `200 SuccessEnvelope<Page<AgentSummary>>`。按 `parent_agent_id` 直接组装 Agent Tree。 | `404 SESSION_NOT_FOUND`、分页错误。只读。 |
| SES-09 | `POST /api/v1/sessions/:session_id/agents`。Body `{parent_agent_id; name; model_reference?; model_reasoning_effort?; policy_preset?; initial_prompt?}`。省略模型、reasoning effort 或 policy 时使用 `roles.subagent` 默认值；Subagent 继承 Parent Workspace。 | `201 SuccessEnvelope<SessionAgentCreateResponse>`。返回 Agent、Session、Assignment 和 Run。 | `404 SESSION_NOT_FOUND`、`404 AGENT_NOT_FOUND`、`422 AGENT_PARENT_INVALID`、`409 POLICY_PRESET_MISSING`、模型选择错误或 `SCHEMA_INVALID`。Parent 必须属于同一 Session。 |

Project、Session 和 Agent 的归属链由 Server 校验。WebUI 左侧只消费 `PRJ-01`、`PRJ-07` 和 `SES-01`，Session 工作台的运行标签页消费 `SES-03`、`SES-07`、`SES-08` 和现有 Session 关联 Route；客户端不得用 Agent 顺序推导 Session。

### 5.3 Task

| ID | 请求 | 成功响应 | 错误、revision、幂等和副作用 |
|---|---|---|---|
| TASK-01 | `GET /api/v1/tasks`。Query `limit?`、`cursor?`、`archive?:'active'\|'archived'\|'all'`，默认 `active`。 | `200 SuccessEnvelope<Page<TaskSummary>>`。排序 key 为 `[created_at, task_id]`。 | 分页错误使用 `PAGE_CURSOR_INVALID` 和 `PAGE_REVISION_CONFLICT`。只读。 |
| TASK-02 | `POST /api/v1/tasks`。Body `{title:string}`，非空，最多 256 字符和 1,024 UTF-8 bytes。 | `201 SuccessEnvelope<TaskSummary>`。 | 单事务创建 Task 并递增 state/collection revision。没有 Idempotency-Key，重复提交可以创建多个 Task。 |
| TASK-03 | `GET /api/v1/tasks/:task_id`。无 Query 或 Body。 | `200 SuccessEnvelope<{task:TaskSummary; root_agent_count:number; total_agent_count:number; active_run_count:number}>`。 | `404 TASK_NOT_FOUND`。count 与 Task 详情不是显式同一 transaction，组合结果可能随并发变化。 |
| TASK-04 | `GET /api/v1/tasks/:task_id/agents`。Query `limit?`、`cursor?`、`parent_agent_id?:Id`。 | `200 SuccessEnvelope<Page<AgentSummary>>`。排序 key 为 `[created_seq, agent_id]`。 | `404 TASK_NOT_FOUND`。只筛选直接 parent，不单独验证 parent 是否存在。分页错误按通用合同处理。 |
| TASK-05 | `POST /api/v1/tasks/:task_id/agents`。Body `{name:ShortText; workspace_id?:Id; model_reference?:ModelRef; model_reasoning_effort?:Identifier; policy_preset?:ShortText; initial_prompt?:Text}`。 | `201 SuccessEnvelope<AgentSummary>`。省略 Workspace 时绑定 Project 默认 Workspace；省略模型、reasoning effort 或 policy 时使用当前 `roles.agent` 默认值。 | `404 TASK_NOT_FOUND`、`404 WORKSPACE_NOT_FOUND`、`409 TASK_ARCHIVED`、`409 POLICY_PRESET_MISSING`、模型选择导致的 `400 SCHEMA_INVALID`。单事务创建 Root Agent、aggregate Session、Assignment、AgentSession 和可选 system Context。没有幂等键。 |
| TASK-06 | `POST /api/v1/tasks/:task_id/archive`。Body `{expected_revision:Revision; purge_after?:Rfc3339Utc\|null}`。 | `200 SuccessEnvelope<TaskSummary>`。 | `404 TASK_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 TASK_NOT_ARCHIVABLE`。所有 Run、Step、Attempt 和 Call 终态后才允许归档。单事务提交。 |
| TASK-07 | `POST /api/v1/tasks/:task_id/restore`。Body `{expected_revision:Revision}`。 | `200 SuccessEnvelope<TaskSummary>`。 | `404 TASK_NOT_FOUND`、`409 REVISION_CONFLICT`。未归档 Task 也可能返回 revision conflict。单事务清空归档字段。 |
| TASK-08 | `DELETE /api/v1/tasks/:task_id?expected_revision=<decimal>`。Query 必填，无 Body。 | `200 SuccessEnvelope<{ok:true}>`。 | `404 TASK_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 TASK_NOT_ARCHIVABLE`、`409 PURGE_REFERENCE_CONFLICT`。数据库删除先提交，随后删除 Artifact 文件。文件删除失败是部分成功，数据库不会恢复。 |

### 5.4 Agent、Message 和 Capability Assignment

| ID | 请求 | 成功响应 | 错误、revision、幂等和副作用 |
|---|---|---|---|
| AG-01 | `GET /api/v1/agents/:agent_id`。无 Query 或 Body。 | `200 SuccessEnvelope<{agent:AgentSummary; session:SessionSummary; active_run:RunSummary\|null}>`。 | `404 AGENT_NOT_FOUND`。多个只读查询不保证显式同一 transaction。 |
| AG-02 | `POST /api/v1/agents/:agent_id/messages`。Header `Idempotency-Key` 必填。Body `{text:Text}`。 | `202 SuccessEnvelope<{message_id:Id; pending_seq:number; run_id:Id}>`。 | 缺 key 返回 `428 MESSAGE_REQUEST_KEY_REQUIRED`。其他错误为 `400 IDEMPOTENCY_KEY_INVALID`、`404 AGENT_NOT_FOUND`、`409 TASK_ARCHIVED`、`409 MESSAGE_REQUEST_KEY_CONFLICT`。同一 verified client、key 和 request digest 重放原响应。单事务写入 Message、PendingMessage 和必要 Run，commit 后 kick Agent。 |
| AG-03 | `POST /api/v1/agents/:agent_id/cancel`。Body `{run_id:Id; expected_revision:Revision}`。 | `200 SuccessEnvelope<RunSummary>`。 | `404 RUN_NOT_FOUND`，包括 Agent 不匹配；`409 REVISION_CONFLICT` 或 `409 RUN_TERMINAL`。单事务取消 Run 和关联活跃对象，commit 后发送 Provider、AutoReview 和 Worker abort。 |
| AG-04 | `POST /api/v1/agents/:agent_id/retry`。Body `{failed_run_id:Id; expected_failed_run_revision:Revision}`。 | `202 SuccessEnvelope<RunSummary>`。 | `404 AGENT_NOT_FOUND` 或 `RUN_NOT_FOUND`；`409 REVISION_CONFLICT` 或 `RUN_NOT_RETRYABLE`；`503 PROVIDER_CREDENTIAL_MISSING`。只允许错误为 `MODEL_STREAM_FAILED`、`PROVIDER_CREDENTIAL_MISSING` 或 `COMPACTION_FAILED` 的最新失败 Run。成功后创建 READY sibling 并异步 kick。 |
| MSG-01 | `GET /api/v1/messages/:message_id`。无 Query 或 Body。 | `200 SuccessEnvelope<MessageDocument>`。 | `404 MESSAGE_NOT_FOUND`。只读。 |
| MSG-02 | `GET /api/v1/pending-messages/:pending_message_id`。无 Query 或 Body。 | `200 SuccessEnvelope<PendingMessageSummary>`。 | `404 PENDING_MESSAGE_NOT_FOUND`。消息被消费后对象可能消失。前端收到 404 时删除本地 pending 项。 |
| AG-05 | `GET /api/v1/agents/:agent_id/capabilities`。Query `limit?`、`cursor?`、`view?:'assigned'\|'loaded'\|'catalog'`，默认 `assigned`。 | `200 SuccessEnvelope<Page<CapabilityAssignmentSummary\|LoadedCapabilitySummary\|CapabilityCatalogEntry>>`。排序 key 为 capability ID 和 definition digest/version。 | `404 AGENT_NOT_FOUND`、`400 PAGE_CURSOR_INVALID`、`409 PAGE_REVISION_CONFLICT`。`catalog` 是该 Agent assignment 表中的冻结 catalog JSON，不等于全局 Catalog。 |
| AG-06 | `POST /api/v1/agents/:agent_id/capabilities/refresh`。Body `{expected_agent_revision:Revision}`。 | `200 SuccessEnvelope<AgentCapabilityState>`。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 AGENT_BUSY`、`409 TASK_ARCHIVED`。只允许 idle Agent。单事务替换 Assignment 并清空 loaded 状态。 |
| AG-07 | `POST /api/v1/agents/:agent_id/capabilities/load`。Body `{capability_ids:Id[]; expected_agent_revision:Revision}`。数组 1 至 1,000 项且唯一。 | `200 SuccessEnvelope<AgentCapabilityState>`。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 TASK_ARCHIVED`、`422 CAPABILITY_NOT_ASSIGNED`。单事务。重复 load 是数据库 no-op，但仍可能递增 Agent revision。 |
| AG-08 | `POST /api/v1/agents/:agent_id/capabilities/unload`。Body 与 AG-07 相同。 | `200 SuccessEnvelope<AgentCapabilityState>`。 | AG-07 的错误之外，还可能返回 `409 CALL_STATE_CONFLICT`。eager Capability 不能 unload。单事务。 |

### 5.5 Run、Step、ModelAttempt 和 Partition 历史

下列列表都使用 `Page<T>`、不透明 cursor 和 collection revision。

| ID | 请求 | 成功响应 | 错误、revision 和副作用 |
|---|---|---|---|
| HIST-01 | `GET /api/v1/agents/:agent_id/runs`。Query `limit?`、`cursor?`、`status?:RunStatus`。 | `200 SuccessEnvelope<Page<RunSummary>>`。排序 key 为 `[created_at, run_id]`。 | `404 AGENT_NOT_FOUND`。只读。 |
| HIST-02 | `GET /api/v1/runs/:run_id/steps`。Query `limit?`、`cursor?`。 | `200 SuccessEnvelope<Page<StepHistorySummary>>`。排序 key 为 `[step_ordinal, step_id]`。 | `404 RUN_NOT_FOUND`。只读。 |
| HIST-03 | `GET /api/v1/agents/:agent_id/model-attempts`。Query `limit?`、`cursor?`、`kind?:'agent'\|'compaction'`。 | `200 SuccessEnvelope<Page<ModelAttemptSummary>>`。排序 key 为 `[created_at, attempt_id]`。 | `404 AGENT_NOT_FOUND`。只读。 |
| HIST-04 | `GET /api/v1/steps/:step_id/model-attempts`。Query `limit?`、`cursor?`。 | `200 SuccessEnvelope<Page<ModelAttemptSummary>>`。排序 key 为 `[attempt_ordinal, attempt_id]`。 | `404 STEP_NOT_FOUND`。只读。 |
| HIST-05 | `GET /api/v1/steps/:step_id/partitions`。Query `limit?`、`cursor?`。 | `200 SuccessEnvelope<Page<PartitionSummary>>`。排序 key 为 `[partition_ordinal, partition_id]`。 | `404 STEP_NOT_FOUND`。只读。 |
| HIST-06 | `GET /api/v1/steps/:step_id/calls`。Query `limit?`、`cursor?`。 | `200 SuccessEnvelope<Page<CallSummary>>`。排序 key 为 `[call_ordinal, call_id]`。 | `404 STEP_NOT_FOUND`。只读。 |
| HIST-07 | `GET /api/v1/model-attempts/:attempt_id?diagnostics=true\|false`。默认 `false`。 | `200 SuccessEnvelope<ModelAttemptSummary>`。`diagnostics=true` 返回 Summary、context revision、高水位、各 digest、budget plan、preparation metadata、provider cache、schema entries 和 output。未定义嵌套结构按 `unknown` 解析。 | `404 MODEL_ATTEMPT_NOT_FOUND`。Diagnostics 可能包含完整 Schema 和模型输出。当前 Access 没有更细权限。只读。 |

### 5.6 Context、Override、Preview、Compaction 和 Fork

| ID | 请求 | 成功响应 | 错误、revision、幂等和副作用 |
|---|---|---|---|
| CTX-01 | `GET /api/v1/agents/:agent_id/context`。Query `limit?`、`cursor?`、`direction?:'forward'\|'backward'`，默认 `backward`。 | `200 SuccessEnvelope<Page<ContextItemSummary>>`。排序 key 为 `[ordinal, context_item_id]`。direction 同时影响比较和排序。集合 revision 是 Session context revision。 | `404 AGENT_NOT_FOUND`、分页错误。只返回摘要，不返回正文。 |
| CTX-02 | `PATCH /api/v1/context/:context_item_id`。Body `{expected_revision:Revision; body_text:Text}`。 | `200 SuccessEnvelope<ContextItemSummary>`。 | `404 CONTEXT_ITEM_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 CONTEXT_LOCKED`、`422 CONTEXT_GROUP_INVALID`。只有普通非 assistant、非 structured Message Context 可编辑。单事务更新 Message、ContextItem 和 Session context revision。 |
| CTX-03 | `GET /api/v1/agents/:agent_id/context/override-targets`。Query 必填 `turn_group_id:Id`，可选 `target_kind:'turn_group'\|'context_item'\|'message_part'\|'call'` 和分页参数。 | `200 SuccessEnvelope<Page<OverrideTarget>>`。Target 包含 agent、session、context revision、target、source digest、source refs、重叠 Override 和 `can_create`。 | `404 AGENT_NOT_FOUND`、`409 CONTEXT_LOCKED`、`422 CONTEXT_GROUP_INVALID`、分页错误。 |
| CTX-04 | `GET /api/v1/agents/:agent_id/context-overrides`。Query `limit?`、`cursor?`。 | `200 SuccessEnvelope<Page<ContextOverrideDocument>>`。排序 key 为 `[created_at, context_override_id]`。 | `404 AGENT_NOT_FOUND`、分页错误。 |
| CTX-05 | `POST /api/v1/context-overrides`。Body `{agent_id:Id; turn_group_id:Id; target_kind:'turn_group'\|'context_item'\|'message_part'\|'call'; target_key:Id; mode:'replace'\|'append_note'; body_text:Text; source_digest:Digest; expected_context_revision:Revision}`。 | `201 SuccessEnvelope<ContextOverrideDocument>`。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 CONTEXT_LOCKED`、`409 CONTEXT_OVERRIDE_CONFLICT`、`409 CONTEXT_OVERRIDE_OVERLAP`、`422 CONTEXT_GROUP_INVALID`。单事务创建 Override 并递增 context revision。 |
| CTX-06 | `GET /api/v1/context-overrides/:context_override_id`。无 Query 或 Body。 | `200 SuccessEnvelope<ContextOverrideDocument>`。 | `404 CONTEXT_OVERRIDE_NOT_FOUND`。只读。 |
| CTX-07 | `PUT /api/v1/context-overrides/:context_override_id`。Body `{mode:'replace'\|'append_note'; body_text:Text; expected_revision:Revision}`。 | `200 SuccessEnvelope<ContextOverrideDocument>`。 | `404 CONTEXT_OVERRIDE_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 CONTEXT_LOCKED`、`409 CONTEXT_OVERRIDE_CONFLICT`、`422 CONTEXT_GROUP_INVALID`。单事务更新并递增 context revision。 |
| CTX-08 | `DELETE /api/v1/context-overrides/:context_override_id?expected_revision=<decimal>`。无 Body。 | `200 SuccessEnvelope<{ok:true}>`。 | `404 CONTEXT_OVERRIDE_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 CONTEXT_LOCKED`、`409 CONTEXT_OVERRIDE_CONFLICT`、`422 CONTEXT_GROUP_INVALID`。单事务删除并递增 context revision。 |
| CTX-09 | `POST /api/v1/agents/:agent_id/context/visibility`。Body `{turn_group_ids:Id[]; visible:boolean; expected_context_revision:Revision}`。数组至少 1 项且唯一。 | `200 SuccessEnvelope<ContextRevisionResponse>`。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`、`409 CONTEXT_LOCKED`、`422 CONTEXT_GROUP_INVALID`。Compaction group 不能隐藏。全部 Group 在一个事务内处理。 |
| CTX-10 | `POST /api/v1/agents/:agent_id/context/reorder`。Body `{ordered_turn_group_ids:Id[]; expected_context_revision:Revision}`。数组至少 1 项且唯一。 | `200 SuccessEnvelope<ContextRevisionResponse>`。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`、`422 CONTEXT_ORDER_INVALID` 或 `CONTEXT_GROUP_INVALID`。必须提供完整未锁定 Group 集合。单事务原子重排。 |
| CTX-11 | `POST /api/v1/agents/:agent_id/context/projection/reset`。Body `{expected_context_revision:Revision; stages?:('tool_result_budget'\|'snip'\|'microcompact'\|'context_collapse')[]}`。stages 最多 4 项且唯一。 | `200 SuccessEnvelope<ContextRevisionResponse>`。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`。省略 stages 时删除全部 Projection Decision，否则只删除指定 stage。单事务。 |
| CTX-12 | `POST /api/v1/agents/:agent_id/context/preview`。Body `{expected_context_revision:Revision}`。 | `200 SuccessEnvelope<ContextBuildPreview>`。包括目标模型、context revision、高水位、digest、budget decision、budget plan、provider-neutral segments、source map、projection decisions 和 diagnostics。嵌套结构按 `unknown` 处理。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`、`500 CONTEXT_BUILD_FAILED`。只读计算，不调用 Provider。 |
| CTX-13 | `POST /api/v1/agents/:agent_id/context/compact`。Body `{expected_context_revision:Revision; pivot_turn_group_id?:Id}`。 | `200 SuccessEnvelope<{changed:boolean; operation_id:Id\|null; model_attempt:ModelAttemptSummary\|null; context:ContextRevisionResponse}>`。 | `404 AGENT_NOT_FOUND`、`409 REVISION_CONFLICT`、`AGENT_BUSY`、`MODEL_ATTEMPT_CONFLICT` 或 `CONTEXT_LOCKED`、`422 CONTEXT_GROUP_INVALID` 或 `CONFIG_INVALID`、`502 COMPACTION_FAILED`。多阶段操作。前端 Abort 不取消 Server 操作。 |
| CTX-14 | `POST /api/v1/agents/:agent_id/context/fork`。Body `{through_turn_group_id:Id; expected_context_revision:Revision; name:ShortText; model_reference?:ModelRef; model_reasoning_effort?:Identifier}`。 | `201 SuccessEnvelope<AgentSummary>`。 | `404 AGENT_NOT_FOUND`、`409 TASK_ARCHIVED`、`FORK_SOURCE_CHANGED` 或 `CONTEXT_LOCKED`、`422 CONTEXT_GROUP_INVALID`、模型选择导致的 `400 SCHEMA_INVALID`。单事务创建同 Task 的 derived Agent/Session 并复制指定完整 Group。没有幂等键。 |

**Context read route 约束：** Projection 生成 `/api/v1/context/:context_item_id` 作为 `read_route`，`CORE-01` 已注册对应 GET。facet 可以用该 Route 读取 Context detail；Message、Result 和 Artifact 正文仍使用各自明确的 Route。

### 5.7 Call、Result 和 Artifact

| ID | 请求 | 成功响应 | 错误、revision、幂等和副作用 |
|---|---|---|---|
| CALL-01 | `GET /api/v1/calls`。Query `limit?`、`cursor?`、`source?:'user'\|'llm'`、`state?:CallState`。 | `200 SuccessEnvelope<Page<CallSummary>>`。排序 key 为 `[created_at, call_id]`。 | 分页错误。只读。 |
| CALL-02 | `POST /api/v1/calls`。Header `Idempotency-Key` 必填。Body `{capability_id:Id; arguments:Record<string,unknown>; workspace_id?:Id; session_id?:Id}`，Facet 省略兼容字段 `session_id`。arguments 的 key 必须非空，嵌套字段由 Capability input Schema 校验。`workspace_id` 必须属于当前 Project；缺失时由 Server 解析默认 Workspace。 | `202 SuccessEnvelope<CallSummary>`。新 Direct Call 初始为 `source:'user'`、`state:'QUEUED'`、`session_id:null`，并返回持久化的 `workspace_id`。 | 缺 key 返回 `428 DIRECT_REQUEST_KEY_REQUIRED`。其他错误为 `400 IDEMPOTENCY_KEY_INVALID`、`404 WORKSPACE_NOT_FOUND`、`409 DIRECT_REQUEST_KEY_CONFLICT`、`422 CAPABILITY_UNAVAILABLE` 或 `CALL_ARGUMENTS_INVALID`、`503 STORE_UNAVAILABLE`。相同 client+key+包含有效 Workspace ID 的 v2 digest 重放原 Call；带 Session 的旧客户端继续使用 v1 digest。持久化后异步 kick。 |
| CALL-03 | `GET /api/v1/calls/:call_id`。无 Query 或 Body。 | `200 SuccessEnvelope<CallDetail>`。 | `404 CALL_NOT_FOUND`。通过 `result_id` 继续读取 RES-01。 |
| CALL-04 | `POST /api/v1/calls/:call_id/approve`。Body `{expected_revision:Revision}`。 | `200 SuccessEnvelope<{call:CallSummary; result:null}>`。 | `404 CALL_NOT_FOUND`、`409 REVISION_CONFLICT` 或 `CALL_STATE_CONFLICT`。只允许 `WAITING_USER`。单事务转为 `QUEUED`，commit 后异步 kick。 |
| CALL-05 | `POST /api/v1/calls/:call_id/reject`。Body 与 CALL-04 相同。 | `200 SuccessEnvelope<{call:CallSummary; result:ResultDocument}>`。 | `404 CALL_NOT_FOUND`、`409 REVISION_CONFLICT` 或 `CALL_STATE_CONFLICT`。只允许 `WAITING_USER`。单事务完成取消 Result，之后可能推进所属 Step。 |
| CALL-06 | `POST /api/v1/calls/:call_id/cancel`。Body 与 CALL-04 相同。 | `200 SuccessEnvelope<{call:CallSummary; result:ResultDocument}>`。 | `404 CALL_NOT_FOUND`、`409 REVISION_CONFLICT` 或 `CALL_STATE_CONFLICT`。允许取消 `WAITING_REVIEW`、`WAITING_USER`、`QUEUED` 和 `EXECUTING`。EXECUTING 时可能 `outcome_unknown=true`。commit 后发送 Worker cancel。 |
| CALL-07 | `POST /api/v1/calls/:call_id/answer`。Body `{expected_revision:Revision; answer:unknown}`。 | `200 SuccessEnvelope<{call:CallSummary; result:ResultDocument|null}>`。 | 只允许 `state:'WAITING'` 且 `wait_reason:'user_input'`。`user-question-v1` 单选提交 string，多选提交 string[]；Policy approval 提交 `{decision:'approve'|'reject'}`。`policy_review` 是只读自动审核阶段，不能显示人工批准按钮。 |
| RES-01 | `GET /api/v1/results/:result_id`。无 Query 或 Body。 | `200 SuccessEnvelope<ResultDocument>`。 | `404 RESULT_NOT_FOUND`。只读。 |
| RES-02 | `POST /api/v1/results/:result_id/include`。Body `{agent_id:Id; expected_context_revision:Revision}`。 | `201 SuccessEnvelope<ContextItemSummary>`。 | `404 RESULT_NOT_FOUND` 或 `AGENT_NOT_FOUND`、`409 REVISION_CONFLICT` 或 `TASK_ARCHIVED`。单事务创建 singleton TurnGroup 和 Result ContextItem。 |
| ART-01 | `GET /api/v1/artifacts/:artifact_id`。可选 `Range` Header，只支持一个 bytes range。 | 无 Range 返回 `200` 和完整文件。合法 Range 返回 `206`。响应使用 Artifact `media_type`，包含 `Accept-Ranges: bytes`、`ETag: "<sha256>"`、`Content-Length`，206 另含 `Content-Range`。不使用 Envelope。 | `404 ARTIFACT_NOT_FOUND`。非法、多 Range、空文件 Range 或越界返回 `416 RANGE_NOT_SATISFIABLE`，并带 `Content-Range: bytes */<length>`。流开始后无法保证 ErrorEnvelope。前端只使用 GET，不使用派生 HEAD。 |

## 6. SSE 需求

### 6.1 Wire 类型和 frame

```ts
type RuntimeEventPublication =
  | { kind: 'stream.delta'; project_id: Id; task_id: Id; session_id: Id;
      agent_id: Id; run_id: Id; step_id: Id; attempt_id: Id; stream_sequence: number;
      delta_type: 'text'|'thinking'|'tool'|'progress'; text?: string;
      provider_call_id?: string; occurred_at: Rfc3339Utc }
  | { kind: 'entity.changed'; state_revision: string;
      changes: ChangedEntityRef[]; occurred_at: Rfc3339Utc }
  | { kind: 'attention.required'; code: string; entity_type: string;
      entity_id: Id; project_id?: Id; task_id?: Id; session_id?: Id;
      agent_id?: Id; run_id?: Id; step_id?: Id; attempt_id?: Id;
      occurred_at: Rfc3339Utc }
  | { kind: 'runtime.notice'; code: string; config_digest?: Digest;
      pair_digest?: Digest; runtime_contract_digest?: Digest;
      details?: Record<string,string|number|boolean|null>; occurred_at: Rfc3339Utc };

interface RuntimeEventEnvelope {
  instance_epoch: Id;
  subscription_id: Id;
  sequence: number;
  state_revision: string;
  metadata_revision: string;
}

type RuntimeEvent = RuntimeEventPublication & RuntimeEventEnvelope;
```

每个 frame 为：

```text
id: <instance_epoch>:<subscription_id>:<sequence>\n
event: <kind>\n
data: <single-line compact JSON>\n
\n
```

### 6.2 建连、同步和重连

facet 必须按以下顺序同步：

```mermaid
sequenceDiagram
    participant F as "Facet"
    participant E as "GET /api/v1/events"
    participant S as "GET /api/v1/snapshot"
    F->>E: "身份 Header"
    E-->>F: "subscription.ready, sequence=1"
    F->>S: "读取 Snapshot"
    S-->>F: "提交状态和 revision"
    E-->>F: "entity.changed 或 stream.delta"
    F->>S: "发生 gap、epoch 变化或 snapshot_required 时重新读取"
```

客户端规则：

1. 先 GET `/health/live`。
2. 再 GET `/health/ready`。
3. Ready 成功后建立 GET `/api/v1/events`。
4. 收到首个 `runtime.notice` 且 `code='subscription.ready'` 后读取 `/api/v1/snapshot`。
5. 只有 Snapshot 与当前 `instance_epoch`、digest 和 revision 对账成功后，才把连接状态标记为 synced。
6. `entity.changed` 先使用 `changes[].read_route` 使对象或列表失效，再根据 `entity_type`、`entity_id`、`owner_id` 和聚合归属字段补充无法通过 URL 前缀命中的 Session Snapshot、Run detail、Run timeline 和 Step output。Context detail 使用已注册的 `CORE-01`。
7. `stream.delta` 只写入本地流式 buffer，不把增量当作已提交 Message。
8. 发现 sequence gap、`instance_epoch` 变化、`snapshot_required`、digest 变化或无法解释的 revision 前进时，关闭当前订阅并重新执行握手。
9. 断线后不能依赖 `Last-Event-ID` replay。当前 Server 只校验该 Header，不恢复历史事件。
10. Server 没有 SSE `retry:` 字段。重连退避由 facet 控制。

### 6.3 事件语义

| 事件 | 前端处理 | 持久化事实 |
|---|---|---|
| `runtime.notice`，`subscription.ready` | 建立 subscription 维度。随后读取 Snapshot。 | 不代表业务对象变化。 |
| `runtime.notice`，`heartbeat` | 更新连接时间和 digest。 | 不触发实体读取。 |
| `runtime.notice`，`snapshot_required` | 丢弃当前增量队列，关闭连接并重新握手。 | 不能从当前订阅恢复丢失事件。 |
| `entity.changed` | 根据 `read_route` 和归属字段使对象、集合及所属聚合读取失效。使用对象 revision 防止旧响应覆盖新响应。 | Store commit 后发布。 |
| `stream.delta` | 按 `step_id + attempt_id + stream_sequence` 追加到流式 buffer。 | SSE frame 不持久化。断线后不能从 SSE replay。 |
| `attention.required` | 更新待处理 Call 或 UI attention。随后读取对应实体。 | 具体对象通过 `entity_id` 读取。 |

SSE buffer 必须有上限。前端不能无限保留 `stream.delta`。当 Step 已由 Message GET 或 Step detail 确认 `stream_closed=true` 时，前端应合并并冻结流式 buffer。

SSE 增量和部分输出是两个不同的事实。Runtime 在确认取消的部分路径中调用 `Store.persistPartialModelOutput()`，可能把 `{text, thinking, incomplete:true}` 写入 `model_attempts.output_json`。该 JSON 没有稳定的 `stream_sequence`，也不构成 SSE replay。当前 `diagnostics=true` 的 ModelAttempt detail 可以读到这类数据，但它不是前端的输出恢复合同。前端必须等待 CORE-04 或最终 Message 读取结果确认输出。

## 7. Artifact 下载需求

Artifact 是唯一的非 JSON、非 SSE 响应。`api-client` 必须支持：

- `GET /api/v1/artifacts/:artifact_id`。
- 无 Range 的完整下载。
- `bytes=start-end`、`bytes=start-` 和 `bytes=-suffixLength` 单 Range 下载。
- `200`、`206`、`404` 和 `416`。
- `Accept-Ranges`、`ETag`、`Content-Length` 和 `Content-Range`。
- 以 `media_type` 创建 Blob 或写入 Tauri 文件。

Server 没有 `Content-Disposition`、下载文件名、multipart Range、`If-Range`、条件 GET 或下载会话。前端不得依赖这些能力。Artifact 文件完整性在下载后由客户端按 ETag 或已知 digest 检查。文件被并发替换、读取中断和 ETag 与实际 bytes 一致性均待运行验证。

## 8. 页面与 API 映射

| 前端能力 | WebUI/GUI | TUI | 主要 API | 本地能力或限制 |
|---|---|---|---|---|
| 连接启动 | `ConnectionGate` | `status` | H-01、H-02、RT-02、RT-01 | 需要身份 Header。 |
| Pair 等待 | `PairGate` | `pair`、`status` | 触发任意 `/api/v1` 请求获得 `CLIENT_UNVERIFIED` | 当前手工编辑 Pair 文件。Pair 生命周期 API 作为后续后端协作需求登记。 |
| Project 和 Workspace | Project switcher、New Project、Project Files | `project` | PRJ-01 至 PRJ-11、WSP-01 至 WSP-05 | New Project 默认使用 PRJ-09 服务端目录浏览与可见表单；PRJ-11 原生选择器是辅助入口，取消必须显示状态。Workspace 管理打开完整编辑器。 |
| Session 导航和创建 | New Task、Task Tree、Session workbench | `session` | PRJ-07、PRJ-08、SES-01 至 SES-09 | 导航固定为 Project -> Task -> Session；Root Agent 保存有效 Workspace 绑定。 |
| Task 列表 | Task Explorer | `tasks` | TASK-01 | 使用 cursor 和 archive filter。 |
| Task 创建和生命周期 | Task Detail | `task create/archive/restore/purge` | TASK-02、TASK-03、TASK-06、TASK-07、TASK-08 | purge 必须二次确认。 |
| Agent 树 | Agent Explorer | `task`、`agent` | TASK-04、TASK-05、AG-01 | 使用 `parent_agent_id` 和 `subagent_list`。 |
| Agent 对话 | Chat/Run View | `agent send`、`agent watch` | AG-02、AG-03、AG-04、MSG-01、MSG-02、RT-02 | 发送必须复用 Idempotency-Key。 |
| Subagent 管理 | Agent Tree、Subagent Panel | `subagent` | CORE-10 至 CORE-12、AG-01、MSG-01、MSG-02 | 创建返回 Agent、Session 和 READY Run。广播目标由 Server 决定。 |
| Run/Step 历史 | Run History、Step Timeline | `history` | HIST-01 至 HIST-07、CORE-02 至 CORE-04、CORE-09 | Run/Step detail、输出快照和 Timeline 已注册。 |
| Capability Catalog | Capability Browser、Capability Detail | `capabilities` | CAP-01、AG-05 至 AG-08、CORE-13、CORE-14 | Catalog 摘要与 detail 分离。load/unload 必须带 Agent revision。 |
| Model、Role 和 Policy 选择 | Agent Create、Config Options | `models`、`policies` | TASK-05、CTX-14、CORE-15 | UI 不解析 Config JSONC，不读取 secret。 |
| Context 浏览 | Context Inspector | `context` | CTX-01、MSG-01、RES-01、ART-01、CORE-01、CORE-05、CORE-16 | Context Item 先读摘要。完整页面使用 TurnGroup 和批量 detail。 |
| Context 编辑 | Context Editor | `context edit` | CTX-02、CTX-09 至 CTX-11 | 所有操作都使用 context revision。 |
| Context Override | Override Editor | `context override` | CTX-03 至 CTX-08 | source digest 和 revision 都要保留。 |
| Context 预览和压缩 | Preview/Compaction Panel | `context preview/compact` | CTX-12、CTX-13 | HTTP Abort 不取消 Server 压缩。 |
| Context fork | Fork Dialog | `context fork` | CTX-14 | 需要确认 source revision。 |
| Projection 和 Goal 诊断 | Context Diagnostics、Step Inspector | `context diagnostics` | CORE-17、CORE-18、HIST-07 | 只显示 digest、decision 和有界 Goal 内容。 |
| Call 审批 | Attention/Call Inspector | `calls` | CALL-01、CALL-03、CALL-06、CALL-07 | `policy_review` 只读；`user_input` 按 `user_prompt` 生成选项/输入并使用 Call revision。 |
| Direct Call | Call Inspector | `call` | CALL-02、CALL-03 | 显式选择 Project Workspace，并使用 Idempotency-Key。 |
| 批量历史读取 | Virtualized History | 不适用 | CORE-05 至 CORE-09 | Batch Route 只读，不使用 Idempotency-Key。 |
| Result 和 Artifact | Result Viewer、Artifact Viewer | `result`、`artifact` | RES-01、RES-02、ART-01 | Artifact 使用 GET 和 Range。 |
| Config | Config Editor | `config` | CFG-01 至 CFG-03 | 独立草稿和 API 控制台可以用 CFG-02 只读验证；结构化设置直接使用自带完整校验和 digest CAS 的 CFG-03 保存。Pair 文件不由 CFG API 管理。 |
| Runtime 诊断 | Dashboard、Connection Diagnostics | `status` | H-01、H-02、RT-01、CORE-19 至 CORE-21 | 只读诊断不返回日志、Prompt、路径或 secret。 |
| 系统通知 | Tauri notification | 不适用 | 无 | 由 Tauri 原生能力完成。 |
| 更新器 | Tauri updater | 不适用 | 无 | 由 Tauri 原生能力完成。 |

### 8.1 Level 2 `A1-A12` 覆盖矩阵

下表把 `lens-core` Level 2 的验收范围映射到 facet 页面和 API。`CORE-*` 表示第 9 节已注册的增量合同。内核内部验收不自动转化为前端页面或 HTTP 管理 API。

| Level 2 | 验收范围 | Facet 页面或客户端职责 | 现有或建议 API | 前端边界 |
|---|---|---|---|---|
| A1 Access | loopback/LAN、HTTP/HTTPS、原生标识、浏览器指纹、未知客户端写入、手动验证和 Pair 文件热加载 | `ConnectionGate`、`PairGate`、身份 Header、health/SSE 握手 | H-01、H-02、RT-01、RT-02 | 当前 Pair 验证和撤销由用户手工编辑 `config/pair.json`。Pair 生命周期 API 作为后续后端协作需求登记。 |
| A2 Runtime | Node.js 默认入口，以及 Node.js/Bun 对共享合同、数据库和 Worker 协议的行为一致性 | Dashboard 和连接诊断只显示安全摘要 | H-01、H-02、RT-01、RT-02、CORE-19 | Node.js/Bun 一致性是 Server 验收项。Runtime 替换、shutdown 和 Worker 管理需求登记在后端协作总表。 |
| A3 Port 与 Adapter | Port version、AdapterManifest、Conformance Test、依赖方向、Policy 边界、Strategy 纯计算和 Capability 分配/加载 | Capability Browser、Assignment/Loaded 状态和 Config Options | CAP-01、AG-05 至 AG-08、CORE-13 至 CORE-15 | 当前 Adapter、Strategy 和 Conformance Test 由内核执行。插件、Adapter 和 Registry 生命周期需求登记在后端协作总表。 |
| A4 Policy | Policy 读取竞态、五个 policy、Auto Review、Call 判定、取消、Recovery、热加载和已判定 Call 不重检 | Agent Create、Calls、Config 和 Call 详情 | TASK-05、AG-02 至 AG-04、CALL-01 至 CALL-06、CFG-01 至 CFG-03、CORE-15 | 前端展示 Call 状态和 revision。Policy Runtime 控制、模拟、回放和人工覆盖需求登记在后端协作总表。 |
| A5 Agent | 多 Root、Parent/Child、无环约束、Subagent Tool、消息复制、Task 归档/恢复和受控清理 | Task Explorer、Agent Tree、Chat 和 Subagent Panel | TASK-03 至 TASK-08、AG-01 至 AG-04、CORE-10 至 CORE-12 | 当前 Task/Agent 使用创建、归档、恢复、清理和 Fork/Config 流程。Rename、元数据和原地配置编辑需求登记在后端协作总表。 |
| A6 Fork | `full`、`compact`、`none`、Preserved Segment、连续 compact 复用、Override 映射和跨 Agent Message 映射 | Context Fork、Agent Tree 和新 Agent 详情 | CTX-05 至 CTX-08、CTX-14、CORE-10 | 当前 Compaction 和 compact fork 使用同步响应。`operation_id` 当前用于谱系关联。通用操作查询、取消和后台任务需求登记在后端协作总表。 |
| A7 Context | Source View、Preview、target-specific Projection/Budget、Processed Context、四层 Projection、Compaction、Fork 和新 Context revision | Context Inspector、Editor、Preview 和 Compaction Panel | CTX-01 至 CTX-14、CORE-01、CORE-04、CORE-16 至 CORE-18 | Projection Decision、Processed Context 和 Budget/Cache 派生数据不能替代 SQLite Canonical State。UI 只能显示明确允许的摘要。 |
| A8 Streaming | preparation、Attempt fencing、Frozen Round、Tool order、Retry/Fallback、在线分区、并发上限和失败副作用隔离 | Chat、Run/Step Timeline、Call attention 和流式输出 buffer | RT-02、AG-02 至 AG-04、HIST-07、CORE-04 | `stream.delta` 是临时增量。最终事实来自 Message、Result、Attempt 或 CORE-04 输出快照。Prepared Model Attempt、Agent IR 和 Cache Plan 当前使用有界摘要，直接页面需求登记在后端协作总表。 |
| A9 Result | 单一规范化 Result、普通失败、整批 Yield、截断、Artifact、跨 Agent 引用和终态后输出丢弃 | Result Viewer、Artifact Viewer 和 Context Include | RES-01、RES-02、ART-01、CORE-07 | `ResultDocument.artifact_ids` 当前定位 Artifact。Artifact 元数据来自 ART-01 响应头。独立 metadata Route 和下载会话需求登记在后端协作总表。 |
| A10 Recovery | ModelAttempt、Worker、Server 中断、迟到事件、`outcome_unknown`、无自动重试和新对象重试 | Dashboard、Run History、Call Inspector 和连接重同步 | AG-03、AG-04、CALL-06、HIST-01 至 HIST-07、RT-01、RT-02、CORE-19、CORE-20 | facet 当前调用已有的 cancel/retry 合同。Recovery status、abort、retry、shutdown 和 Worker 控制需求登记在后端协作总表。 |
| A11 Events | revisions、订阅 sequence、先订阅后 Snapshot、缓冲事件、心跳、epoch 变化、可丢失事件和集合分页 | 所有页面的 Query 失效、SSE buffer 和完整重同步 | RT-01、RT-02、所有集合 Route、CORE-09 | 当前 SSE 合同不提供 replay。后续 replay、事件历史和可靠投递需求登记在后端协作总表。实体事实必须重新读取 Snapshot 或对象/分页 Route。 |
| A12 Config | 原子热加载、非法配置回退、`provider/model`、Runtime Role、Model Profile、AdapterManifest、Secret 引用、Tokenizer 占位和并发修改提示 | Config Editor、Agent Create、Fork Dialog 和配置诊断 | CFG-01 至 CFG-03、TASK-05、CTX-14、CORE-15 | UI 使用结构化 options，不解析 Config JSONC 猜测选项。Pair 文件当前通过独立人工流程管理，Pair API 需求登记在后端协作总表。 |

## 9. 已采用的增量后端 API

本节原为 facet 的后端需求清单。当前 `lens-core` 工作树已采用并注册 `CFG-02`、`PRJ-01..PRJ-11`、`WSP-01..WSP-05`、`SES-01..SES-09`、`CORE-01..CORE-35` 和 `CALL-07`。后端修改路径或字段时，必须同步 `contracts-types`、错误状态映射和本文。

### 9.1 P1 功能合同

| ID | 建议 Route | 请求和成功响应 | 原因、错误、revision 和验收 |
|---|---|---|---|
| CORE-01 | `GET /api/v1/context/:context_item_id` | 无 Query 或 Body。返回 `200 SuccessEnvelope<ContextItemDetail>`。除 `ContextItemSummary` 外，返回 `source_route`、`source_kind`、`editable` 和 `locked`。 | 当前 Projection 生成该 `read_route`，但 Server 只有 PATCH。不存在返回 `404 CONTEXT_ITEM_NOT_FOUND`。读取不改变 Context revision。 |
| CORE-02 | `GET /api/v1/runs/:run_id` | 无 Query 或 Body。返回 `200 SuccessEnvelope<RunDetail>`，包括 Run、Agent/Session 引用、当前状态、revision、active step 引用和错误信息。 | 当前只有 Agent 下的 Run 分页。不存在返回 `404 RUN_NOT_FOUND`。读取必须在一个只读事务中生成关联引用，或者明确返回 `state_revision`。 |
| CORE-03 | `GET /api/v1/steps/:step_id` | 无 Query 或 Body。返回 `200 SuccessEnvelope<StepDetail>`，包括 Step、Run 引用、Attempt、Partition、Call、Goal Message 引用、Assistant Message 引用、`stream_closed`、revision 和错误信息。 | 当前只有 Run 下的 Step 分页。不存在返回 `404 STEP_NOT_FOUND`。响应不得把完整 Prompt、Provider secret 或内部日志作为隐式字段返回。 |
| CORE-04 | `GET /api/v1/steps/:step_id/output` | 无 Query 或 Body。返回 `200 SuccessEnvelope<StepOutputSnapshot>`。快照必须表达 `text`、`thinking`、`incomplete`、`attempt_id`、`assistant_message_id`、`stream_closed`、`last_persisted_stream_sequence`、Attempt revision、Step revision 和 `source`。 | SSE `stream.delta` 不 replay，Runtime 的内存 `stream_sequence` 当前也没有持久化。部分取消路径可能已把 `{text, thinking, incomplete:true}` 写入 `model_attempts.output_json`。没有可用输出时返回 `source:'none'`，不把 diagnostics detail 当作稳定恢复合同。 |
| CORE-10 | `POST /api/v1/agents/:agent_id/subagents` | Header `Idempotency-Key` 必填。Body `SubagentCreateRequest`。返回 `201 SuccessEnvelope<SubagentCreateResponse>`。 | 创建 Agent、Session、Assignment、可选 Context 和 `READY` Run。`policy_preset` 和 `assignment_capability_ids` 由 Subagent Role 决定，不由客户端提交。`fork_context=none` 时 `initial_prompt` 和 `initial_message` 至少一项必须为非空字符串；`full`/`compact` 可以不提供初始输入，缺失字段不得生成空 Message。错误包括 `404 AGENT_NOT_FOUND`、`409 TASK_ARCHIVED`、`409 POLICY_PRESET_MISSING`、`409 FORK_SOURCE_CHANGED`、`409 MODEL_ATTEMPT_CONFLICT`、`422 SUBAGENT_INPUT_REQUIRED`、`422 CALL_ARGUMENTS_INVALID` 和 `502 COMPACTION_FAILED`。Compact Fork 完成后再提交并返回，HTTP Abort 不取消 Server 操作。相同已验证客户端、key 和 request digest 必须重放同一结果。缺少或非法 Idempotency-Key 使用 `400 IDEMPOTENCY_KEY_INVALID`。 |
| CORE-11 | `POST /api/v1/agents/:agent_id/subagent-messages` | Header `Idempotency-Key` 必填。Body `SubagentMessageRequest`。返回 `202 SuccessEnvelope<SubagentMessageResponse>`。 | 目标必须是同 Task 的 Subagent。错误包括 `400 IDEMPOTENCY_KEY_INVALID`、`404 AGENT_NOT_FOUND`、`409 TASK_ARCHIVED`、`409 MESSAGE_REQUEST_KEY_CONFLICT` 和 `422 SUBAGENT_TARGET_INVALID`。目标不存在或不是 Subagent 时使用 `AGENT_NOT_FOUND` 或 `SUBAGENT_TARGET_INVALID`，并在 details 中标记目标字段。写入独立 Message、PendingMessage 和必要的目标 Run。key 重放不得重复入队。 |
| CORE-12 | `POST /api/v1/agents/:agent_id/subagent-broadcasts` | Header `Idempotency-Key` 必填。Body `SubagentBroadcastRequest`。返回 `202 SuccessEnvelope<SubagentBroadcastResponse>`。 | Root Agent 广播到直接 Children。Subagent 广播到 Parent 和同 Parent 的其他 Siblings，排除调用者且不递归到更深后代。没有目标时返回 `delivered:0`，不是错误。Server 计算目标集合，客户端不得提交跨 Task 目标。错误包括 `400 IDEMPOTENCY_KEY_INVALID`、`404 AGENT_NOT_FOUND`、`409 TASK_ARCHIVED` 和 `409 MESSAGE_REQUEST_KEY_CONFLICT`。一次广播必须在一个写事务中保持目标顺序和结果对应关系，每个目标创建独立 Message 和 PendingMessage。 |
| CORE-13 | `GET /api/v1/capabilities/:capability_id` | 无 Query 或 Body。返回 `200 SuccessEnvelope<CapabilityDetail>`。未分配给 Agent 的 Capability 也允许读取全局安全 detail。 | 返回 input/output Schema、effect scope、load mode、model surfaces、definition version/digest、timeout、output limit 和安全 Adapter metadata。不得返回 secret、Provider key、本地绝对路径或原始 Provider wire 请求。未知 Definition 返回 `422 CAPABILITY_UNAVAILABLE`，沿用当前 ErrorCode 映射。 |
| CORE-14 | `GET /api/v1/agents/:agent_id/capabilities/:capability_id` | 无 Query 或 Body。返回 `200 SuccessEnvelope<AgentCapabilityDetail>`。 | `404 AGENT_NOT_FOUND`、`422 CAPABILITY_UNAVAILABLE` 或 `422 CAPABILITY_NOT_ASSIGNED`。Capability 存在但不属于该 Agent 时返回 `CAPABILITY_NOT_ASSIGNED`。detail 不能绕过 Agent Assignment 读取被隐藏的运行时 Schema。 |
| CORE-15 | `GET /api/v1/config/options` | 无 Query 或 Body。返回 `200 SuccessEnvelope<ConfigOptions>`，包含 `config_digest`、`catalog_revision`、可提交的 Model reference、`provider_id`、`credential_status`、上下文窗口、允许的 reasoning effort、四种 Runtime Role 默认值、fallback routing、Model Harness Profile 语义摘要、Policy preset、五种 Policy value 的说明和 effect scope 说明。 | 只读，不改变 metadata revision。`credential_status` 只能是 `available`、`missing` 或 `not_required`。响应不得返回 Provider options、环境变量值、API key、secret、原始 wire model ID 或完整 system prompt。配置不可用返回 `503 CONFIG_INVALID`、`503 ADAPTER_INCOMPATIBLE` 或 `503 STORE_UNAVAILABLE`。 |
| CORE-16 | `GET /api/v1/agents/:agent_id/context/turn-groups` | Query 使用 `TurnGroupPageQuery`。返回 `200 SuccessEnvelope<Page<TurnGroupSummary>>`，集合 revision 为 Session context revision。 | 返回 Group `state`、`kind`、`ordinal`、首尾 Context ordinal、item count、`locked`、`visible` 和 revision。`locked` 必须按最新 Compaction boundary 计算，不能由客户端根据 ordinal 猜测。错误包括 `404 AGENT_NOT_FOUND`、`400 PAGE_CURSOR_INVALID` 和 `409 PAGE_REVISION_CONFLICT`。 |
| CORE-17 | `GET /api/v1/agents/:agent_id/context/projection/decisions` | Query 使用 `limit?`、`cursor?`。返回 `200 SuccessEnvelope<Page<ProjectionDecisionDocument>>`，集合 revision 为 Context revision。 | 返回 stage、decision key、source/override digest、tokenizer、stage version、config digest 和结构化 decision。`decision` 没有更窄 Schema 时按 `unknown` 解析。错误包括 `404 AGENT_NOT_FOUND` 和分页错误。不得返回完整 Provider Request 或 Prompt 正文。 |
| CORE-18 | `GET /api/v1/steps/:step_id/goal` | 无 Query 或 Body。返回 `200 SuccessEnvelope<GoalDocument>`，包含 source digest、source byte length、`truncated` 和有界 Message 正文。 | 当前 Runtime 有 `currentGoalView()`，但没有 HTTP 读取 Route。不存在 Step 返回 `404 STEP_NOT_FOUND`。Goal Message 缺失返回 `404 MESSAGE_NOT_FOUND`。正文上限必须固定，截断后仍保留 source digest，客户端不得把截断正文当作完整 Goal。 |

CORE-10 至 CORE-12 对应当前内部 `Store.createSubagent()`、`sendSubagentMessage()`、`broadcastSubagentMessage()` 和 `AgentRuntime.createSubagent()`。这些方法的存在只证明后端内部能力存在，不能证明 HTTP 已暴露。三条 Route 的 Idempotency-Key 需要后端在写入边界增加持久化 replay 记录。若后端暂不实现 replay，必须把 Route 标记为不可自动重试，不能让客户端伪造幂等。

CORE-04 的恢复合同必须区分三种状态：SSE 中的临时 delta、ModelAttempt 中可能存在的 `incomplete` partial output 和最终 Assistant Message。`stream_sequence` 只有在 Server 明确持久化时才能作为恢复游标。客户端不能从 `output_json` 的文本长度反推序号。

### 9.2 P2 批量读取和聚合合同

以下 Batch Route 解决完整历史页面的 N+1 请求问题。它们必须共享下列合同：请求数组为 1 至 1,000 个唯一 ID。重复 ID 返回 `400 SCHEMA_INVALID`。响应按请求 ID 的首次顺序排列。不存在的对象进入 `missing_ids`，单个缺失不使整个请求失败。请求总大小仍受 4 MiB body limit 限制。响应带 `state_revision`，表示同一只读事务的全局状态版本。Batch Route 只读，不接受 `Idempotency-Key`，也不使用对象 revision。

| ID | 建议 Route | 请求和成功响应 | 原因、错误和验收 |
|---|---|---|---|
| CORE-05 | `POST /api/v1/context-items/batch` | Body `{context_item_ids:Id[]}`。返回 `200 SuccessEnvelope<BatchReadResponse<ContextItemDetail>>`。 | 用于 Context Inspector 一次读取多个摘要和 source route。只返回当前可见合同字段。请求 Schema 无效返回 `400 SCHEMA_INVALID`，Store 不可读返回 `503 STORE_UNAVAILABLE`。 |
| CORE-06 | `POST /api/v1/messages/batch` | Body `{message_ids:Id[]}`。返回 `200 SuccessEnvelope<BatchReadResponse<MessageDocument>>`。 | 用于批量恢复 Message 正文和 structured metadata。不得通过单个失败对象取消其他对象。响应不返回 Provider secret。 |
| CORE-07 | `POST /api/v1/results/batch` | Body `{result_ids:Id[]}`。返回 `200 SuccessEnvelope<BatchReadResponse<ResultDocument>>`。 | 用于 Result Viewer 和 Context hydration。Artifact 仍通过 ART-01 下载。Result 正文和 structured 字段必须遵守单对象 Route 的大小限制。 |
| CORE-08 | `POST /api/v1/calls/batch` | Body `{call_ids:Id[]}`。返回 `200 SuccessEnvelope<BatchReadResponse<CallDetail>>`。 | 用于 Attention、Call Inspector 和历史页面。返回的 Call revision 仍用于 approve、reject 和 cancel 的 CAS。 |
| CORE-09 | `GET /api/v1/runs/:run_id/timeline` | Query 使用 `RunTimelineQuery`。返回 `200 SuccessEnvelope<RunTimeline>`。`include_calls=false` 时 `calls=null`。 | Run Timeline 和 TUI history 不应串行读取多个 detail Route。`404 RUN_NOT_FOUND`、分页错误和 `503 STORE_UNAVAILABLE` 必须可区分。该聚合 Route 不能替代 CORE-02、CORE-03，也不能返回未提交 Prompt。 |

Batch Route 不是把 Snapshot 扩大为无限历史。Snapshot 仍受现有实体上限约束。facet 必须使用有界并发、Query 缓存和批量去重。CORE-05 至 CORE-09 完成后，前端不应为每个 Context Item 产生独立的 Message、Result 或 Call 请求。

### 9.3 P1 运行诊断合同

完整 Lens 前端包含 Dashboard、Connection Diagnostics 和本地运行状态摘要。当前 Health、Ready、Snapshot 和 SSE notice 可以支持基础连接状态，但不能支持安全的运行诊断页面。以下 Route 都是只读 Route。

| ID | 建议 Route | 成功响应 | 原因、错误和安全边界 |
|---|---|---|---|
| CORE-19 | `GET /api/v1/runtime/diagnostics` | `200 SuccessEnvelope<RuntimeDiagnostics>`。包含 `instance_epoch`、state/metadata revision、三个 digest、readiness blocker、pending restart 和 access contract。 | 当前字段分散在 Health/Ready、Snapshot 和 Event metadata。读取失败返回 `503 STORE_UNAVAILABLE` 或 `503 RECOVERY_INCOMPLETE`。不得返回日志正文、Prompt、配置 secret、Pair 文件内容或本地路径。 |
| CORE-20 | `GET /api/v1/runtime/operations` | `200 SuccessEnvelope<RuntimeOperations>`。嵌套诊断按 `unknown` 解析。 | 当前 `AgentRuntime.unconfirmedAttemptIds()`、`DirectCallRuntime.unconfirmedCallIds()` 和 `MaintenanceController` 只在进程内可用。该 Route 只返回摘要和计数，不暴露日志或 Provider 请求。没有任何写入、abort、shutdown 或 retry 动作。 |
| CORE-21 | `GET /api/v1/runtime/storage` | `200 SuccessEnvelope<RuntimeStorageStats>`。 | 当前 Store 和 ArtifactCoordinator 没有面向前端的统计合同。字节数使用十进制字符串。读取失败返回 `503 STORE_UNAVAILABLE`。不得返回 SQLite 文件路径、Artifact 根路径、文件名中的 secret 或文件正文。 |

### 9.3.1 当前基线新增的资源与观测合同

以下 Route 已在当前 `lens-core/u/tuna` 注册，并由 facet 的 `OperationsTasks`、`OperationsAgents`、`SessionSidePanel`、`OperationsResults` 和 `OperationsRuntime` 使用。

| ID | 请求和成功响应 | 前端约束 |
|---|---|---|
| CORE-24 | `PATCH /api/v1/tasks/:task_id`，Body `{title:string; expected_revision:Revision}`；返回 `SuccessEnvelope<TaskSummary>`。 | 只在未归档 Task 上提交，使用当前 Task revision；冲突不得覆盖本地编辑。 |
| CORE-25 | `PATCH /api/v1/agents/:agent_id`，Body 必须包含 `expected_revision` 和至少一个 metadata 字段；返回 `SuccessEnvelope<AgentSummary>`。 | 只能在 Agent 无活动 Run 时更新 `name`、`model_reference`、`model_reasoning_effort` 或 `policy_preset`；model 和 policy 选择来自 `CORE-15`。Chat 的 Mode 快捷切换只提交当前 Agent 的 `{expected_revision, policy_preset}`，等待 `AG-01` 回读后才允许发送；不得把选择扩展到整个 Session。 |
| CORE-26 | `GET /api/v1/agents/:agent_id/pending-messages`，Query 使用 `limit/cursor`；返回 `SuccessEnvelope<Page<PendingMessageSummary>>`。 | `pending_message_id` 的对象 revision 用于后续编辑或撤回；正文通过 `MSG-01` 读取。 |
| CORE-27 | `PATCH /api/v1/pending-messages/:pending_message_id`，Body `{text:string; expected_revision:Revision}`；返回 `SuccessEnvelope<{pending_revision;pending_message;message}>`。 | 只允许 `origin:user`，同时提交 PendingMessage object revision。 |
| CORE-28 | `DELETE /api/v1/pending-messages/:pending_message_id?expected_revision=...`；返回 `SuccessEnvelope<{ok:true;pending_revision:Revision}>`。 | 仅显式用户操作；不自动重试。 |
| CORE-29 | `POST /api/v1/agents/:agent_id/pending-messages/reorder`，Body `{expected_pending_revision;ordered_pending_message_ids}`；返回新的 `pending_revision` 和完整顺序。 | 必须提交同一 Agent 当前完整集合，使用 PendingMessage collection CAS；opaque page 不完整时不能在客户端猜测顺序。 |
| CORE-30 | `GET /api/v1/sessions/:session_id/timeline`，Query `limit/cursor` 以及可选 `agent_id`、`role`、`query`；返回 `SuccessEnvelope<Page<SessionTimelineEntry>>`。 | timeline 是 aggregate Session Message 视图，不能用 SSE 或 Snapshot 替代已提交正文。 |
| CORE-31 | `GET /api/v1/artifacts`，Query 支持分页、`ownership` 和 Project/Task/Session/Agent/Call/media type 过滤；返回 `SuccessEnvelope<Page<ArtifactMetadata>>`。 | 仅展示安全 metadata，不展示本地路径；下载仍使用 ART-01。 |
| CORE-32 | `GET /api/v1/artifacts/:artifact_id/metadata`；返回 `SuccessEnvelope<ArtifactMetadata>`。 | 详情可用于校验 sha256、长度和归属，不替代 Artifact bytes。 |
| CORE-33 | `GET /api/v1/openapi.json`；返回未包装的 OpenAPI 3.1 JSON document。 | 客户端按 document response 解析，不要求 `SuccessEnvelope`。 |
| CORE-34 | `GET /api/v1/runtime/metrics`；返回 `text/plain` Prometheus exposition。 | 客户端按 text response 展示，不尝试 JSON.parse 或 Envelope 解包。 |
| CORE-35 | `GET /api/v1/runtime/traces`，Query `limit`、`after_sequence`；返回 `SuccessEnvelope<{items;next_sequence;has_more}>`。 | 只显示已脱敏的 HTTP trace；分页 cursor 使用 sequence，不在客户端生成。 |

当前 CORE-19 至 CORE-23、CORE-33 至 CORE-35 提供只读摘要或有界记录分页。`MAINT-01` 提供手动触发一次 purge/GC 周期的已注册合同。Recovery、shutdown、abort 和其他运维控制的后续后端协作需求见 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md)。

### 9.4 MAINT-01 手动维护周期合同

`lens-core` 的 `MaintenanceController.runCycle()` 按保留策略清理到期 Archived Task，并删除无数据库引用且不处于 pending 写入的 Artifact 文件。`MAINT-01` 复用同一互斥周期；周期正在执行时立即返回跳过结果，不排队第二次运行。

| 项目 | 合同 |
|---|---|
| Route | `POST /api/v1/runtime/maintenance/run` |
| Body | `{confirm:true}`，`additionalProperties:false`。缺少确认或值为 false 返回 `400 SCHEMA_INVALID`。 |
| 成功响应 | `200 SuccessEnvelope<MaintenanceRunResult>`。字段为 `{purged_task_count:number,purged_task_ids:Id[],deleted_artifact_file_count:number,skipped_running:boolean}`。 |
| 语义 | 一次调用等价于当前 `runCycle()`：先执行到期 Task purge，再执行 Artifact GC。周期已在运行时不排队第二个周期，直接返回 `skipped_running:true` 和零计数。 |
| 并发与重试 | 不要求 `Idempotency-Key`；客户端不得自动重试。重复提交必须来自用户的第二次显式确认。 |
| 安全 | 继承已验证 Pair 身份。响应不得返回 Artifact 本地路径、SQLite 路径、Provider secret 或文件内容。Task ID 可用于审计，文件只返回数量。 |
| 错误 | `400 SCHEMA_INVALID`、`403 CLIENT_UNVERIFIED`、`500 INTERNAL_ERROR`、`503 RECOVERY_INCOMPLETE` 或 `503 STORE_UNAVAILABLE` 按现有错误映射返回。 |
| 审计 | 成功和跳过都应产生不含敏感路径的结构化 Server log；失败继续发布现有 `maintenance_purge_failed` 或 `maintenance_gc_failed` runtime notice。 |

该合同描述当前一次维护周期的输入、输出和并发语义。更多维护控制、Recovery、shutdown 和运维 API 作为后续候选需求登记在统一后端需求总表。

### 9.5 后端协作需求入口

后端协作需求不再在本文维护功能排除列表。当前缺口、兼容期适配和后续候选需求统一见 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md)。

## 10. `api-client` 和 `domain` 实现要求

### 10.1 `api-client`

`packages/api-client` 必须提供：

- Base URL 和 scheme 管理。
- WebUI、GUI 和 TUI 的身份 Header Provider。
- JSON Envelope 解析和 `LensApiError` 归一化。
- `AbortController` 传递。
- `Page<T>` 和不透明 cursor。
- `expected_revision`、`expected_context_revision` 和 `expected_file_digest` 参数封装。
- Message、Direct Call 和 CORE-10 至 CORE-12 的 Idempotency-Key 生成与重放。尚未实现 replay 的建议 Route 不得被客户端自动重试。
- Context Item、Run、Step、Output、Subagent、Capability、Config Options、Batch 和 Runtime Diagnostics 的类型安全请求封装。
- Batch 请求的唯一 ID 校验、请求顺序保持、`missing_ids` 和 4 MiB body limit。
- SSE GET parser、frame 校验、subscription 状态和重连。
- Artifact GET、Range、ETag 和 Blob/文件流处理。
- 对 HEAD 的显式禁止，特别是 `/api/v1/events` 和 Artifact。

`api-client` 不负责 React、Ink、Zustand、文件编辑、SQLite、Provider 或页面业务。

### 10.2 `domain`

`packages/domain` 必须维护：

- 当前 `baseUrl`、身份状态、Pair 状态、health 状态和 connection state。
- `instance_epoch`、`subscription_id`、SSE sequence、`state_revision` 和 `metadata_revision`。
- Query key。Query key 必须包含 Route、过滤条件、客户端身份和 Active Project 作用域。
- Collection revision 和 cursor 失效。
- 对象 revision 和 409 冲突状态。
- `stream.delta` buffer。Buffer key 为 `step_id + attempt_id`，增量必须按 `stream_sequence` 去重和排序。
- Step Output 状态。客户端必须区分临时 SSE delta、`incomplete` partial output 和最终 Assistant Message。没有 `last_persisted_stream_sequence` 时不得伪造恢复游标。
- `snapshot_required`、gap、digest 变化和 Pair revoke 的重同步状态机。
- Context Item 摘要与 Message/Result/Artifact 源对象的关联，以及 TurnGroup、Projection Decision 和 Goal detail。
- Subagent 的 parent、children、siblings 关系，创建后的 Agent/Session/READY Run 关联和广播结果。
- Capability detail、Agent assignment、Model/Role/Policy options 和敏感字段遮罩。
- Batch 读取的请求顺序、缺失对象和全局 `state_revision`。
- Runtime diagnostics 的只读摘要。不得把日志、Prompt、Pair 文件、路径或 secret 放入 domain 状态。

推荐状态机：

```mermaid
stateDiagram-v2
    [*] --> Disconnected
    Disconnected --> HealthChecking: "配置 baseUrl 或主动重连"
    HealthChecking --> PairGate: "403 CLIENT_UNVERIFIED"
    HealthChecking --> ReadyChecking: "live 成功"
    ReadyChecking --> PairGate: "ready 返回 Pair 或身份错误"
    ReadyChecking --> Subscribing: "ready 成功"
    Subscribing --> Snapshotting: "subscription.ready"
    Snapshotting --> Synced: "Snapshot 对账成功"
    Synced --> Resyncing: "gap、snapshot_required、digest 或 epoch 变化"
    Resyncing --> Subscribing: "创建新订阅"
    Synced --> PairGate: "Pair revoke 或 CLIENT_UNVERIFIED"
    Synced --> Disconnected: "网络断开"
```

### 10.3 非 HTTP 本地能力 Port

以下 Port 是 GUI/TUI 为完整前端体验需要的本地能力。它们不是 `lens-core` `/api/v1` Route。具体 Tauri command 名称、权限和平台实现属于 facet 实现合同，当前固定输入、输出和平台安全要求。

```ts
interface NativeIdentityPort {
  readClientMac(): Promise<string>;
  getOrCreateHardwareId(): Promise<string>;
}

interface KeyringPort {
  readHardwareId(): Promise<string | null>;
  writeHardwareId(value: string): Promise<void>;
}

interface LocalFilePort {
  openPairFile(): Promise<void>;
  openConfigFile(): Promise<void>;
}

interface NotificationPort {
  notify(input: { title: string; body: string }): Promise<void>;
}

interface UpdaterPort {
  check(): Promise<{ available: boolean; version: string | null }>;
  install(): Promise<void>;
}
```

本地 Port 必须遵守以下边界：

- `NativeIdentityPort.readClientMac()` 的值只用于当前请求，不写入日志或普通文件。`hardware_id` 优先由 `KeyringPort` 保存。
- `LocalFilePort` 可以打开用户配置的 `config/pair.json` 和 Config 文件，但不能由 WebUI 读取 Pair 文件内容。
- 本地 Port 不执行 SQLite、Provider、Agent、Call、Policy、Recovery 或 maintenance 业务逻辑。
- `NotificationPort` 和 `UpdaterPort` 只负责系统能力。它们不改变 HTTP 领域状态。
- WebUI 对这些 Port 返回“不支持”状态，并继续使用 browser fingerprint 和同源代理。

## 11. 页面验收标准

- [ ] 三端只通过 `packages/api-client` 访问 HTTP 和 SSE。
- [ ] WebUI 使用同源 proxy 或 reverse proxy，不依赖当前 Server 的 CORS。
- [ ] 所有 `/api/v1` 请求都发送正确身份 Header。
- [ ] PairGate 不调用 Pair 管理 API，并明确提示手工修改 `config/pair.json`。
- [ ] 收到 `CLIENT_UNVERIFIED` 时使用有限退避，不快速轮询。
- [ ] 启动顺序为 health、ready、SSE、`subscription.ready`、Snapshot。
- [ ] SSE 断线、sequence gap、epoch 变化、digest 变化和 `snapshot_required` 都会触发完整重同步。
- [ ] `entity.changed` 使用 `read_route` 失效对象或集合，并通过 `CORE-01` 读取 Context detail。
- [ ] Message 和 Direct Call 的网络不确定重试复用同一个 Idempotency-Key 和相同正文。
- [ ] Subagent 创建、单播和广播使用独立的 Idempotency-Key，并能显示 Agent、Session、READY Run 和投递结果的关系。
- [ ] Capability Browser 能读取 Catalog 摘要、Capability detail 和 Agent assignment detail，不显示 secret、Provider key 或本地路径。
- [ ] Agent 创建和 Config Options 使用结构化 Model、Role、Policy 和 Profile 数据，不解析 Config JSONC 猜测选项。
- [ ] 所有 revision mutation 处理 409，不静默覆盖 Server 状态。
- [ ] 分页 cursor 不被解析、修改或跨 Route 复用。
- [ ] Context、Message、Result 和 Call 的读取关系使用 Batch Route 或有界并发，不产生无限 N+1 请求。
- [ ] Context Inspector 能读取 TurnGroup、Projection Decision 和有界 Goal detail，并保留 context revision 和 source digest。
- [ ] Run/Step 页面能通过 CORE-04 区分 SSE 临时增量、partial output 和最终 Assistant Message。
- [ ] Dashboard 通过只读 Runtime Diagnostics 显示运行摘要，不暴露日志、Prompt、路径或 secret。
- [ ] 首屏先显示 Project 和 Active Workspace，再显示 Task -> Session，且不把 Workspace 或 Agent 变成树节点；Session 只显示 Chat、Activity、Context 和 Agents；Activity 能筛选 Message、Run 和 Call；Settings 能进入 General、Models、Runtime Roles、Policy、Tools、MCP 和 LSP；Diagnostics 能进入 Overview、Runtime、Logs 和 APIs；移动宽度为单列且焦点顺序稳定。
- [ ] `CORE-15` 显示模型凭据可用性但不泄露密钥；凭据缺失时创建和发送操作被阻止并能打开 Models；失败 Run 只对合同允许的错误提供显式 Retry。
- [ ] New Task 和 Chat 都提供 Plan/Execute 与 `/mode`；Plan 优先映射 `Plan`、回退 `Read`，Execute 优先映射 `Execute`、回退 `Write`；自定义 preset 可选且原名提交；Chat 仅在当前 Agent 空闲时使用 CORE-25 revision CAS 更新，并在回读完成前禁止发送。
- [ ] 切换 Project 会清除旧 Project 的 Snapshot、revision 和 Query cache，并使用新 Project 重新执行 SSE -> Snapshot 握手；未激活 Project 不读取其 Task 下的 Session。
- [ ] New Session、Direct Call、Browse、Search、Read 和 New Folder 都提交或显示有效 `workspace_id`；既有 Session 显示 Root Agent 实际绑定的 Workspace。
- [ ] Runtime 页的 `MAINT-01` 显示 registered 状态，要求显式 `{confirm:true}`，禁用自动重试，并呈现成功、并发跳过或错误结果。
- [ ] UI 不直接读取 SQLite、Pair 文件、Artifact 路径或 Provider secret。
- [ ] Artifact 只使用 GET，不使用派生 HEAD，并正确处理 200、206、404 和 416。
- [ ] `stream.delta` 被视为临时增量。最终内容必须由已提交 Message 或 CORE-04 输出快照确认。
- [ ] 当前未运行验证的行为保持“待运行验证”标记。

## 12. 代码证据索引

| 主题 | 证据 |
|---|---|
| Route 注册 | `lens-core/apps/server/src/http/server.ts:309-1265` |
| 通用 Schema、Envelope、分页和错误处理 | `lens-core/apps/server/src/http/server.ts:45-121`、`:845-1166` |
| 客户端身份 | `lens-core/apps/server/src/modules/access/client-identity.ts:1-90` |
| Pair 文件和人工验证 | `lens-core/apps/server/src/modules/access/pair-store.ts:1-220` |
| Domain 状态和 Page | `lens-core/packages/contracts/src/domain.ts:1-91` |
| Error codes | `lens-core/packages/contracts/src/errors.ts:1-100` |
| SSE wire 类型 | `lens-core/packages/contracts/src/events.ts:1-48` |
| SSE 订阅和溢出 | `lens-core/apps/server/src/modules/events/event-bus.ts:1-220` |
| Snapshot mapper | `lens-core/apps/server/src/modules/store/store.ts:4440-4518` |
| Response mapper | `lens-core/apps/server/src/modules/store/store.ts:5933-6210` |
| Subagent Store command | `lens-core/apps/server/src/modules/store/store.ts:385-605` |
| Subagent Runtime and compact fork | `lens-core/apps/server/src/modules/agent/runtime.ts:367-475` |
| Partial ModelAttempt output | `lens-core/apps/server/src/modules/agent/runtime.ts:1240-1320`、`lens-core/apps/server/src/modules/store/store.ts:4860-4869` |
| Capability Definition and Subagent capabilities | `lens-core/packages/contracts/src/capability.ts:1-61`、`lens-core/apps/server/src/modules/capability/core.ts:18-73`、`:191-233` |
| Capability Registry and Adapter metadata | `lens-core/apps/server/src/modules/capability/registry.ts:75-171`、`:264-310`、`lens-core/packages/contracts/src/adapter.ts:17-29` |
| Model、Role、Policy and Profile | `lens-core/apps/server/src/modules/config/schema.ts:1-185`、`lens-core/apps/server/src/modules/config/runtime.ts:17-115`、`:280-380`、`lens-core/apps/server/src/modules/model/model-profile.ts:1-195` |
| Context Goal and Projection reads | `lens-core/apps/server/src/modules/store/store.ts:1397-1435`、`:4035-4060`、`:4297-4335`、`lens-core/apps/server/src/modules/context/projection.ts:1-115` |
| Context TurnGroup schema | `lens-core/migrations/001-core.sql:363-414` |
| Maintenance and runtime diagnostics sources | `lens-core/apps/server/src/modules/maintenance/controller.ts:1-105`、`lens-core/apps/server/src/modules/agent/runtime.ts:226-240`、`lens-core/apps/server/src/modules/execution/direct-call-runtime.ts:88-105` |
| Context read route 缺口 | `lens-core/apps/server/src/modules/context/projection.ts:241-245`、`lens-core/apps/server/src/http/server.ts:547-551` |
| Level 2 验收范围 | `lens-core/docs/architecture/harness-level2-architecture.md:823-838` |
| Canonical State 和派生对象边界 | `lens-core/docs/architecture/harness-level2-architecture.md:50-91`、`lens-core/CONTEXT.md:111-121`、`lens-core/CONTEXT.md:201-215`、`lens-core/CONTEXT.md:302` |
