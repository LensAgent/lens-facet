# lens-facet

`lens-facet` 是 LensAgent 的前端仓库，用于连接和操作 Lens Core。

## WebUI

环境要求：Node.js `>=24.0.0`、pnpm `11.16.0`。

```powershell
pnpm install
pnpm run dev
```

常用工程命令：

| 命令 | 作用 |
|---|---|
| `pnpm run dev` | 启动 WebUI 开发服务器 |
| `pnpm run typecheck` | TypeScript 检查 |
| `pnpm run lint` | ESLint 检查 |
| `pnpm test` | 运行现有测试 |
| `pnpm run build` | Vite 生产构建 |

## 文档

2026-09-19 之前的前端架构、UI 设计、计划、需求分析和日期快照已归档到 `waste/2026-09-19/`，不再作为当前规范。

当前保留：

- [AGENTS.md](./AGENTS.md) — 仓库级工程与维护规则。
- [CONTEXT.md](./CONTEXT.md) — 当前术语、客户端状态与同步语境。
- [docs/2026-09-19/current-system-architecture.md](./docs/2026-09-19/current-system-architecture.md) — 基于当前源码与 CodeGraph 重建的 Facet 架构快照。
- [docs/DOCUMENT-LIFECYCLE.md](./docs/DOCUMENT-LIFECYCLE.md) — 文档治理与归档规则。
- [waste/manifest.md](./waste/manifest.md) — 历史归档清单。
- [packages/facet-dist/README.md](./packages/facet-dist/README.md) — 发布包运行说明。

需要确认当前行为时，直接检查现有代码、配置、测试和可运行结果，不从 `waste/` 反推。

## 许可证

本项目使用 [Apache License 2.0](./LICENSE)，版权归 LensAgent 所有，详见 [NOTICE](./NOTICE)。
