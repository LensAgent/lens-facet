# lens-facet

`lens-facet` 是用于观察、测试和操作 `lens-core` HTTP/SSE 后端的前端仓库。当前 WebUI 以可用的 Agent Harness 为首屏：Task 对话、流式输出、工具调用、审批和右侧 Inspector 优先；完整 Operations/API 控制中心作为辅助入口。Tauri GUI 和 Ink TUI 仍未实现。

## WebUI

环境要求：Node.js `>=24.0.0`、pnpm `11.16.0`。开发服务器把同源 `/health` 和 `/api` 请求代理到 `http://127.0.0.1:4317`；可用 `VITE_LENS_PROXY_TARGET` 覆盖后端地址。

```powershell
pnpm install
pnpm run dev
```

当前工程命令：

| 命令 | 作用 |
|---|---|
| `pnpm run dev` | 启动 WebUI 开发服务器 |
| `pnpm run typecheck` | 严格 TypeScript 检查 |
| `pnpm run lint` | ESLint 检查 |
| `pnpm test` | Vitest 合同与状态测试 |
| `pnpm run build` | Vite 生产构建 |

## 文档入口

| 目的 | 文档 |
|---|---|
| 编码 Agent 规则 | [AGENTS.md](./AGENTS.md) |
| 文档目录与分类 | [docs/README.md](./docs/README.md) |
| 文档生命周期与迁移 | [docs/DOCUMENT-LIFECYCLE.md](./docs/DOCUMENT-LIFECYCLE.md) |
| 前端技术栈与架构基线 | [docs/architecture/frontend-tech-stack.md](./docs/architecture/frontend-tech-stack.md) |
| 前端 HTTP、SSE 和本地能力需求 | [docs/architecture/frontend-api-requirements.md](./docs/architecture/frontend-api-requirements.md) |
| WebUI 当前实现合同 | [docs/architecture/webui-implementation.md](./docs/architecture/webui-implementation.md) |
| 需求可追踪矩阵 | [docs/architecture/requirements-traceability.md](./docs/architecture/requirements-traceability.md) |
| 历史资料说明 | [waste/README.md](./waste/README.md) |
| 历史迁移清单 | [waste/manifest.md](./waste/manifest.md) |

## 资料状态

- 当前 WebUI 实现位于 `apps/webui` 和 `packages/`；当前规范必须位于 `docs/` 的已登记稳定位置。
- 日期快照位于 `docs/YYYY-M-D[-NN]/`，不代表当前规范。
- 仍有追溯价值但已被替代的资料位于 `docs/outdated/`。
- 彻底弃用或失效的资料位于 `waste/`。

## 许可证

本项目使用 [MIT License](./LICENSE)。
