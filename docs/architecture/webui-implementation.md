# lens-facet WebUI 当前实现合同

> 状态：已实现
>
> 日期：2026-08-13
>
> `lens-core` 合同基线：`0631371df6ed4635a1bd503c04a0ebb56f3e05ea`
>
> 治理说明：本文于 2026-08-15 从日期快照 `docs/2026-8-13-01/webui-implementation.md` 原样提升为 `docs/architecture/` 当前规范，用于修复 `docs/README.md` 指向不存在目录的问题。内容未做实质性改写，仍描述 2026-08-13 时的实现范围（通用 Route 驱动诊断工作台）；本仓库正在进行的会话式 UI 重设计见 `docs/design/webui-chat-redesign-plan.md`，采纳后需回来更新本文。`docs/2026-8-13-01/` 中的原快照按生命周期规则保留，不代表当前规范。

本文记录当前 WebUI 的实现边界、代码入口和验证状态。HTTP Route、Schema、错误、SSE 和页面验收要求仍以 [frontend-api-requirements.md](./frontend-api-requirements.md) 为准。

## 1. 已实现范围

| 范围 | 当前实现 |
|---|---|
| Workspace | pnpm workspace、TypeScript/ESM、Node `>=24.0.0` |
| WebUI | React 19、Vite、TanStack Query、Zustand |
| 合同类型 | `packages/contracts-types` 保存来源 commit、82 个错误码和关键 wire 类型 |
| HTTP/SSE | `packages/api-client` 是唯一 `fetch` 所有者；实现 JSON、Artifact 和 SSE 传输 |
| 状态 | `packages/domain` 保存连接、同步、事件、请求日志和流式 ring buffer |
| UI | `packages/ui-core` 保存工作台、主要领域页面和诊断组件 |
| 端入口 | `apps/webui` 保存浏览器身份、本地存储、QueryClient、同源代理和启动装配 |

WebUI 提供 Dashboard、Task、Agent、Message、Call、Context、Config、Capability、History、Result 和 Artifact 工作台。Route Catalog 登记 77 条显式 Route；Fastify 派生 HEAD、Pair 管理、通用 operation abort、维护写操作和内部派生对象 Route 不在清单中。

## 2. 传输与身份边界

- `apps/`、`packages/domain` 和 `packages/ui-core` 禁止直接调用 `fetch`。
- 普通请求保留 HTTP status、correlation ID、响应 JSON、错误 code、retryable、details 和耗时。
- `AbortController` 只取消客户端等待，不表示 Server 已取消 Store、Compaction 或 Worker 操作。
- WebUI 使用 `X-Lens-Client-Kind: browser` 和 `X-Lens-Browser-Fingerprint`。浏览器 fingerprint 存在 localStorage，不是 secret。
- PairGate 只显示设备白名单等待状态和人工编辑 `config/pair.json` 的提示。WebUI 不读取 Pair 文件。
- 请求日志最多 100 条，不记录身份 Header；Config `content` 在日志中遮罩。

## 3. 幂等、revision 和分页

- `AG-02`、`CALL-02`、`CORE-10`、`CORE-11` 和 `CORE-12` 为显式幂等 mutation。
- 每次用户动作生成一个 `Idempotency-Key`。pending 期间禁止重复提交；网络不确定时保留当前 key 和相同正文。
- 成功后或正文变化后生成新 key。
- revision/CAS 冲突显示错误详情并要求重新读取，客户端不自动覆盖。
- cursor 保持不透明。`PAGE_CURSOR_INVALID` 或 `PAGE_REVISION_CONFLICT` 时丢弃 cursor 并读取第一页。

## 4. SSE 与同步

同步顺序固定为：

```mermaid
sequenceDiagram
    participant UI as "WebUI"
    participant H as "health"
    participant E as "SSE"
    participant S as "Snapshot"
    UI->>H: "GET /health/live"
    UI->>H: "GET /health/ready"
    UI->>E: "fetch /api/v1/events"
    E-->>UI: "runtime.notice / subscription.ready"
    UI->>S: "GET /api/v1/snapshot"
    S-->>UI: "committed state"
```

SSE 使用 `fetch + ReadableStream + AbortController`。客户端不发送 `Last-Event-ID`，不实现 replay。sequence gap、epoch 变化、已携带 digest 的变化、`snapshot_required`、流断开或 Snapshot 对账失败都会关闭旧流并重新握手。

`entity.changed` 按浏览器帧合并 Query invalidation。`stream.delta` 按 `step_id:attempt_id` 分区，单个文本或 thinking buffer 最多保留 32,768 字符。事件列表最多 200 条，attention 列表最多 50 条。SSE 不直接覆盖 Server 实体。

## 5. WebUI 运行

默认开发端口为 `4173`。Vite 把 `/health` 和 `/api` 代理到 `VITE_LENS_PROXY_TARGET`，未设置时使用 `http://127.0.0.1:4317`。

```powershell
pnpm run dev
```

生产部署必须为 `/health` 和 `/api` 提供同源 reverse proxy。当前 WebUI 不依赖 CORS。

## 6. 当前验证状态

2026-08-13 已执行：

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test`
- `pnpm run build`
- `git diff --check`

真实 `lens-core` HTTP/SSE、Pair 文件人工验证、Config 写入、Provider 调用、Artifact Range、长时间重连和高频流式负载仍需在运行中的后端实例上验证。Tauri GUI、Ink TUI、PWA 离线缓存和生产 reverse proxy 尚未实现。
