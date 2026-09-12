# 文档目录

本文档是 `lens-facet` 的文档入口。所有新建的 `docs/` 子目录都必须在这里登记用途和规范状态。

## 分类

| 分类 | 位置 | 作用 | 是否为当前规范 |
|---|---|---|---|
| 架构与合同 | `docs/architecture/` | 保存已确认的架构、边界、合同、不变量和验收文档 | 是 |
| 设计材料 | `docs/design/` | 保存实现前的设计和仍在讨论的方案 | 否，采纳后必须提升到当前规范 |
| 文档规则 | `docs/DOCUMENT-LIFECYCLE.md` | 定义分类、优先级、快照和迁移规则 | 是，属于仓库治理 |
| 日期快照 | `docs/YYYY-M-D[-NN]/` | 保存特定日期和基线的分析、设计或审查结果 | 否 |
| 已替代资料 | `docs/outdated/` | 保存仍有追溯价值但已被当前资料替代的内容 | 否 |

## 当前架构入口

| 主题 | 文档 | 状态 |
|---|---|---|
| 前端技术栈与三端架构 | [frontend-tech-stack.md](./architecture/frontend-tech-stack.md) | 当前架构；WebUI 已实现，GUI/TUI 待实现 |
| 前端 HTTP、SSE 和本地能力需求 | [frontend-api-requirements.md](./architecture/frontend-api-requirements.md) | 当前 API 适配基线 |
| WebUI 当前实现合同 | [webui-implementation.md](./architecture/webui-implementation.md) | 已实现，动态后端交互部分待运行验证 |
| WebUI 组件系统决策 | [ui-component-system-decision.md](./architecture/ui-component-system-decision.md) | 已采纳。Mantine 9 默认主题和 Facet CSS 边界 |
| UI 术语表 | [ui-terminology.md](./architecture/ui-terminology.md) | 当前 UI 术语和定义 |
| Project/Task/Session 层级需求 | [session-hierarchy-requirements.md](./architecture/session-hierarchy-requirements.md) | 当前前端资源层级和界面归属合同 |
| 后端协作与演进需求 | [backend-collaboration-requirements.md](./architecture/backend-collaboration-requirements.md) | 当前后端协作需求总表；包含后续候选需求 |

当前已确认 WebUI 实现架构。Tauri GUI 和 Ink TUI 仍只有设计基线。后续实现必须在文件中写明状态，并把入口加入本页；不得因为 `lens-core` 存在同名概念就直接复制其合同。

## 当前设计材料

| 主题 | 文档 | 状态 |
|---|---|---|
| WebUI 重构计划 | [webui-restructure-plan.md](./design/webui-restructure-plan.md) | 待决策，未开始实现；非当前规范 |
| WebUI 组件库化与 Kimi 交互优化 | [webui-componentization-and-kimi-optimization-plan.md](./design/webui-componentization-and-kimi-optimization-plan.md) | 已实现并完成提交前核查；非当前规范 |
| WebUI 会话式改版计划 | [webui-chat-redesign-plan.md](./design/webui-chat-redesign-plan.md) | 历史设计材料，已被当前架构文档取代；非当前规范 |

## 写作与维护

- 稳定文档保留可长期使用的结论、边界和入口；易变分析放入日期目录。
- 日期快照必须记录日期、基线、非当前规范声明和当前文档入口。
- 文档被替代但仍有追溯价值时移动到 `docs/outdated/`；彻底失效时按 [文档生命周期](./DOCUMENT-LIFECYCLE.md) 迁移到 `waste/`。
- 迁移或删除文档前检查仓库内相对链接，并同步 `waste/manifest.md`（适用于进入 `waste/` 的内容）。
- 不能由静态代码或当前文档确认的动态结论必须标记为“待运行验证”。
