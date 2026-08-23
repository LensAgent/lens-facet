# lens-facet WebUI 当前实现合同

> 状态：已实现
> 日期：2026-08-24
> `lens-core` 合同基线：`9bcbbfc9c33a36eaab05269c09304c001a201c09`
> 治理说明：本文描述当前 Harness-first 实现。HTTP Route、Schema、错误、SSE 和页面验收以 [frontend-api-requirements.md](./frontend-api-requirements.md) 为准。后端缺口和后续协作需求以 [backend-collaboration-requirements.md](./backend-collaboration-requirements.md) 为准。

## 1. 实现范围

| 范围 | 当前实现 |
|---|---|
| Workspace | pnpm workspace、TypeScript/ESM、Node `>=24.0.0` |
| WebUI | React 19、Vite、Mantine 9、Lucide、TanStack Query、Zustand |
| 信息架构 | Harness-first；首屏是 New Task/Session 对话，左侧只显示 Workspace -> Task -> Session，控制中心为二级入口 |
| Session 工作台 | Chat、Trace、Context、Agents、Runs、Calls 标签页；对话时间线、流式输出、Run 状态、工具 Call、审批/用户输入、错误和 Composer |
| Session 归属 | Agent/Subagent 只在 Session 的 `Agents` 标签页管理；Files 保持 Workspace 入口 |
| 合同类型 | `packages/contracts-types` 保存来源 commit、96 个错误码、97 条已注册 Route 和关键 wire 类型 |
| HTTP/SSE | `packages/api-client` 是唯一 `fetch` 所有者 |
| 状态 | `packages/domain` 保存连接、同步、事件、请求日志和流式 ring buffer |
| UI | `packages/ui-core` 保存 Mantine Provider、Dashboard、领域操作页、会话工作台、设置和诊断组件 |

主要入口是 `packages/ui-core/src/App.tsx`。默认入口是 `SessionComposer`；已选 Session 由 `ChatView.tsx` 和 `SessionSidePanel.tsx` 的标签页组件组成 Harness 工作台。Agent/Subagent 管理位于 Session 的 `Agents` 标签。Dashboard、Tasks、Calls、History、Context、Results、Runtime 和 APIs 仍由控制中心导航进入；Models、Capabilities、Integrations、Logs 位于 Settings。

## 2. Route 覆盖

当前目标 Catalog 登记 97 条已在 `lens-core` 注册的显式 Route 和 1 条需求型 `MAINT-01`，共 98 条唯一 `method + path`。Fastify 派生 HEAD 不是业务能力。

- 已注册 Route 的领域入口分布在 Harness 主路径、`Operations*.tsx`、Settings 页面、Workspace Direct Call 工作台、同步控制器和 API client。
- APIs 页的 Reference 显示每条 Route 的 availability；按领域的 Route Console 可执行剩余低频或调试调用。
- `MAINT-01` 在 Runtime 页显式标记为 required Route，要求 `{confirm:true}`，并在后端采用前允许返回 `ROUTE_NOT_FOUND`。它不自动重试。

## 3. 传输与身份边界

- `apps/`、`packages/domain` 和 `packages/ui-core` 禁止直接调用 `fetch`。
- 浏览器使用 `X-Lens-Client-Kind: browser` 和 localStorage fingerprint；两者不是 secret。
- PairGate 显示稳定的等待状态和人工编辑 `config/pair.json` 的提示，不读取 Pair 文件。有限退避探测在后台执行，确认批准前不得切换成健康检查状态。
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

根目录 [design.md](../../design.md) 锁定现代极简运维风格与 Harness-first 工作台。左侧只显示 Workspace -> Task -> Session。对话和高频 Run/Call 状态优先。Session runtime、Context、Agents/Subagents、Runs 和 Calls 位于 Session 顶部标签页。Workspace Files 从 Workspace 入口打开。密集事实网格、有界表格和 JSON inspector 留在控制中心。绿色只用于产品标识和健康状态。主操作沿用 Mantine 默认主题。深色为默认模式，用户可以显式选择浅色。动画只用于小范围反馈，并遵守 reduced motion。移动宽度必须使用单列布局，元素不得重叠。

Mantine 9 是 WebUI/GUI React 组件基线，并使用组件库默认主题。`packages/ui-core/src/theme.tsx` 只根据用户偏好选择深浅色，不覆盖 Mantine token 或组件默认值。`tokens.css` 只负责工作台布局和领域视图，不得重定义 Mantine 的按钮、输入、选择、Modal 或 Tabs 主题。正常工作流只展示对象、状态、错误和动作。Prompt、Schema 与实现说明只进入文档或诊断页。组件属性和 Facet CSS 的边界见 [WebUI 组件系统决策](./ui-component-system-decision.md)。统一术语见 [UI 术语表](./ui-terminology.md)。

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
- Playwright Chromium：桌面 `1440x900`、移动 `390x844`，深色/浅色的 New Task、Settings 和 Workspace；无可见元素越界或页面异常

本轮 Harness-first 静态实现已通过上述门禁；真实服务已启动并验证 health、Task/Agent/Message 创建、失败 Run、Run timeline 和 Context 读取。Provider 本次返回 `MODEL_STREAM_FAILED`，因此成功 Assistant 回复和工具审批流仍待可用 Provider 的浏览器验证。

真实 `lens-core@9bcbbfc9c33a36eaab05269c09304c001a201c09` 的 HTTP/SSE、Pair、Config CAS、Provider 调用、Artifact Range、长时间重连和高频流式负载仍待完整运行验证。本轮浏览器回归覆盖 PairGate、New Task、Settings 和 Workspace；配对后的 Session/Run/Call 成功路径仍待可用 Provider 验证。`MAINT-01` 后端采用、请求确认、并发跳过、审计日志和无敏感路径响应也待运行验证。
