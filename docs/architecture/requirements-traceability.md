# lens-facet 需求可追踪矩阵

> 状态：当前规范
>
> 日期：2026-08-30
>
> Core 基线：`LensAgent/lens-core@3481f8eb6e866baaa5991f3b4d8f76723497c63e`

## 1. 状态定义

- **已实现**：代码、合同和自动测试均有仓库内证据。
- **已联调**：除静态证据外，已与真实 Core 服务完成浏览器验证。
- **候选**：已登记 idea，但没有当前 Route 或交付承诺。实现前必须先补合同和验收。
- **待运行验证**：静态门禁通过，但仍缺少指定平台、负载或真实数据证据。

## 2. 当前实现

| ID | 需求 | 状态 | 实现证据 | 自动验证 |
|---|---|---|---|---|
| UI-01 | 用户可按 Project -> Task -> Session 导航；Workspace 属于 Project，不成为树层级 | 已联调 | `App.tsx`、`TaskTree.tsx`、`ProjectModal.tsx` | `app-navigation.test.ts`、浏览器矩阵 |
| UI-02 | 左下角只显示连接状态和 Settings；Settings 与 Diagnostics 按意图分开，不再显示 Control Center 入口 | 已联调 | `AppChrome.tsx`、`app-navigation.ts`、`ControlCenterContent.tsx`、`App.tsx` | typecheck、lint、build、浏览器矩阵 |
| UI-03 | Session 只保留 Chat、Activity、Context 和 Agents 四个标签；Activity 用筛选器合并 Message、Run 和 Call；ID、revision 和错误码默认收进 Technical details | 已联调 | `SessionSidePanel.tsx`、`ChatView.tsx` | `session-tabs.test.ts`、浏览器矩阵 |
| UI-04 | 侧栏固定为 Project 选择、Workspace 选择和 Project 范围的 Task -> Session 树；Workspace 管理从 Project 动作打开，不成为树层级 | 已联调 | `TaskTree.tsx`、`App.tsx`、`ProjectModal.tsx` | `app-navigation.test.ts`、浏览器矩阵 |
| CFG-UI-01 | Config 页面保留 JSONC 注释；语义无变化时不发送 CFG-03 | 已实现 | `config-editor.ts`、`SettingsAgents.tsx`、`SettingsModels.tsx`、`SettingsPolicy.tsx`、`SettingsIntegrations.tsx` | `config-editor.test.ts` |
| MODEL-UI-01 | 新 Task 与 Chat 在模型凭据缺失时阻止新工作，显示可执行说明并打开 Models；旧 `MODEL_STREAM_FAILED` 可结合 `CORE-15` 映射为凭据问题 | 已联调 | `SessionComposer.tsx`、`ChatView.tsx`、`run-failure.ts` | `run-failure.test.ts`；Core model credential/retry tests；真实 Retry 完成 |
| MODE-UI-01 | New Task 与 Chat 可快速切换 Plan/Execute；Chat 只更新当前空闲 Agent，切换期间禁止发送；自定义 preset 保留在 More 和 `/mode` | 已实现 | `PolicyModeControl.tsx`、`policy-mode.ts`、`SessionComposer.tsx`、`ChatView.tsx` | `policy-mode.test.ts`；typecheck、lint、build；桌面/390px 浏览器矩阵 |
| SES-REC-01 | SES-02 响应不确定时，使用原 Idempotency-Key 和完全相同正文恢复，不创建第二个 Session | 已实现 | `session-create.ts`、`SessionComposer.tsx`、`SessionRecoveryNotice.tsx` | `session-create.test.ts`；Core Session replay tests |
| A11Y-01 | Session tab 与 tabpanel 使用稳定的双向关联 | 已实现 | `SessionSidePanel.tsx`、`SessionOverview.tsx` | `session-tabs.test.ts` |
| CALL-UI-01 | Call answer 草稿和展开状态跨标签保留，成功或终态后清除 | 已实现 | `call-ui-state.ts`、`CallDisclosure.tsx`、`CallUserPrompt.tsx` | `call-ui-state.test.ts`、`call-user-prompt.test.ts` |
| SSE-01 | Stream buffer 有字符上限和条目上限，且不驱逐仍有观察者的条目 | 已实现 | `packages/domain/src/stream-buffer.ts` | `stream-buffer.test.ts` |
| CONTRACT-01 | Facet 能检查 Core Route、错误码、来源 commit、digest 和数量漂移 | 已实现 | `scripts/contracts-sync.mjs`、`packages/contracts-types/src/metadata.ts`、`error-codes.ts` | `pnpm contracts:check`、`routes.test.ts` |
| MAINT-01 | 用户确认后运行一次共享互斥维护周期；结果不泄露本地路径 | 已实现 | `OperationsRuntime.tsx`；Core `server.ts` 和 `maintenance/controller.ts` | Core HTTP/maintenance tests、Facet typecheck |

F1 至 F10 的原始问题、结论和实现结果保留在 [组件化与交互优化设计记录](../design/webui-componentization-and-kimi-optimization-plan.md)。当前行为以 [WebUI 当前实现合同](./webui-implementation.md) 为准。

## 3. 后续 idea

`FUT-01` 至 `FUT-16` 全部保持候选状态。它们的详细范围在 [后端协作与演进需求](./backend-collaboration-requirements.md#8-后续候选需求登记) 中维护：

| 范围 | ID | 当前状态 |
|---|---|---|
| Pair、后台 Operation、Recovery 和进程控制 | FUT-01 至 FUT-03 | 候选 |
| 元数据、派生运行视图和 Artifact 下载扩展 | FUT-04 至 FUT-06 | 候选 |
| Adapter/Plugin、Policy Runtime、Model/Mode/Provider Routing | FUT-07 至 FUT-09 | 候选 |
| Project 文件能力、Session 协作、历史搜索/导出/删除 | FUT-10 至 FUT-12 | 候选 |
| API 版本、部署、GUI/TUI 平台能力和大规模性能 | FUT-13 至 FUT-16 | 候选 |

候选 idea 进入实现时，必须把状态改为“已采用”，并同时增加 Route/Schema 或平台合同、错误与权限边界、迁移策略、Core 测试、Facet 适配和页面验收。没有这些证据时，不得把候选文案显示成当前产品能力。

## 4. 交付门禁

每次 Core 合同变化后运行：

```bash
LENS_CORE_PATH=../lens-core pnpm contracts:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

涉及 Pair、Provider、SSE、Project/Workspace、Session 创建、Call 或 Maintenance 的变更还必须连接真实 Core 服务验证。涉及布局时，至少检查桌面、390x844 移动视口、浅色和深色模式。
