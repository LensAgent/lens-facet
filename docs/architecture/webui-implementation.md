# lens-facet WebUI 当前实现合同

> 状态：已实现
> 日期：2026-08-23
> `lens-core` 合同基线：`9bcbbfc9c33a36eaab05269c09304c001a201c09`
> 治理说明：本文描述当前 Harness-first 实现。HTTP Route、Schema、错误、SSE 和页面验收以 [frontend-api-requirements.md](./frontend-api-requirements.md) 为准。后端缺口和后续协作需求以 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md) 为准。

## 1. 实现范围

| 范围 | 当前实现 |
|---|---|
| Workspace | pnpm workspace、TypeScript/ESM、Node `>=24.0.0` |
| WebUI | React 19、Vite、TanStack Query、Zustand |
| 信息架构 | Harness-first；首屏是 New Task/Session 对话，左侧只显示 Workspace -> Task -> Session，控制中心为二级入口 |
| Session 工作台 | Chat、Trace、Context、Agents、Runs、Calls 标签页；对话时间线、流式输出、Run 状态、工具 Call、审批/用户输入、错误和 Composer |
| Session 归属 | Agent/Subagent 只在 Session 的 `Agents` 标签页管理；Files 保持 Workspace 入口 |
| 合同类型 | `packages/contracts-types` 保存来源 commit、96 个错误码、97 条已注册 Route 和关键 wire 类型 |
| HTTP/SSE | `packages/api-client` 是唯一 `fetch` 所有者 |
| 状态 | `packages/domain` 保存连接、同步、事件、请求日志和流式 ring buffer |
| UI | `packages/ui-core` 保存 Dashboard、领域操作页、会话工作台、设置和诊断组件 |

主要入口是 `packages/ui-core/src/App.tsx`。默认入口是 `SessionComposer`；已选 Session 由 `ChatView.tsx` 和 `SessionSidePanel.tsx` 的标签页组件组成 Harness 工作台。Agent/Subagent 管理位于 Session 的 `Agents` 标签。Dashboard、Tasks、Calls、History、Context、Results、Runtime 和 APIs 仍由控制中心导航进入；Models、Capabilities、Integrations、Logs 位于 Settings。

## 2. Route 覆盖

当前目标 Catalog 登记 97 条已在 `lens-core` 注册的显式 Route 和 1 条需求型 `MAINT-01`，共 98 条唯一 `method + path`。Fastify 派生 HEAD 不是业务能力。

- 已注册 Route 的领域入口分布在 Harness 主路径、`Operations*.tsx`、Settings 页面、Workspace Direct Call 工作台、同步控制器和 API client。
- APIs 页的 Reference 显示每条 Route 的 availability；按领域的 Route Console 可执行剩余低频或调试调用。
- `MAINT-01` 在 Runtime 页显式标记为 required Route，要求 `{confirm:true}`，并在后端采用前允许返回 `ROUTE_NOT_FOUND`。它不自动重试。

## 3. 传输与身份边界

- `apps/`、`packages/domain` 和 `packages/ui-core` 禁止直接调用 `fetch`。
- 浏览器使用 `X-Lens-Client-Kind: browser` 和 localStorage fingerprint；两者不是 secret。
- PairGate 只显示等待状态和人工编辑 `config/pair.json` 的提示，不读取 Pair 文件。
- Config 请求日志遮罩内容；身份 Header 不进入请求日志。
- Artifact 只能通过 ART-01 GET 下载；可选单 Range 由客户端显式输入。

## 4. 幂等、revision 与分页

- `AG-02`、`CALL-02`、`CORE-10`、`CORE-11` 和 `CORE-12` 使用服务端要求的 Idempotency-Key。
- pending mutation 禁止重复提交；网络错误不自动重试。
- Task archive/restore/purge、Run cancel/retry、Call 决策、Context projection、Override 和 Capability load/unload 都使用后端返回的 revision CAS。
- cursor 保持不透明；分页冲突时丢弃 cursor 并读取第一页。

## 5. SSE 与同步

同步顺序固定为 health live、health ready、SSE 订阅、Snapshot。SSE 不 replay；sequence gap、epoch 变化、digest 变化、`snapshot_required` 或断开都会重新握手。`entity.changed` 通过 `read_route` 失效 Query；`stream.delta` 写入按 step/attempt 分区的有界 buffer，最终事实必须回读 Message 或 CORE-04。

Dashboard、Calls、History、Runtime 和 Context 页消费同一连接状态与 Query 缓存，不为同一实体建立第二事实源。

## 6. 视觉系统

根目录 [design.md](../../design.md) 锁定现代极简运维风格与 Harness-first 工作台：左侧只显示 Workspace -> Task -> Session；对话和高频 Run/Call 状态优先，Session runtime、Context、Agents/Subagents、Runs、Calls 进入 Session 顶部标签页，Workspace Files 从 Workspace 入口打开；密集事实网格、有界表格和 JSON inspector 留在控制中心；绿色只用于健康和主操作；深色默认、浅色显式选择；动画仅限小反馈并遵守 reduced motion。布局必须在移动宽度下降为单列且不得重叠。

## 7. 运行

开发端口为 `4173`；Vite 将 `/health` 和 `/api` 代理到未设置时的 `http://127.0.0.1:4317`：

```powershell
pnpm run dev
```

生产部署必须为 `/health` 和 `/api` 提供同源 reverse proxy。

## 8. 验证状态

2026-08-23 已通过：

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test`
- `pnpm run build`

本轮 Harness-first 静态实现已通过上述门禁；真实服务已启动并验证 health、Task/Agent/Message 创建、失败 Run、Run timeline 和 Context 读取。Provider 本次返回 `MODEL_STREAM_FAILED`，因此成功 Assistant 回复和工具审批流仍待可用 Provider 的浏览器验证。

真实 `lens-core@9bcbbfc9c33a36eaab05269c09304c001a201c09` 的 HTTP/SSE、Pair、Config CAS、Provider 调用、Artifact Range、长时间重连、高频流式负载和浏览器截图回归仍待运行验证。`MAINT-01` 后端采用、请求确认、并发跳过、审计日志和无敏感路径响应也待运行验证。
