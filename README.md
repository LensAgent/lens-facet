# lens-facet

分仓版 Lens 浏览器工作台与同源反向代理 Host（pnpm workspace；可发布 Host 包 `@lensagent/facet` `0.1.4`）。

> [!IMPORTANT]
> **新用户与新功能贡献请前往统一主仓库 [LensAgent/lens-agent](https://github.com/LensAgent/lens-agent)。**
>
> `lens-agent` 是新一代单仓库实现，其中的 `facet-web/`（React 19 + Tailwind CSS 4）与 `facet-host/`（Ktor Netty）已全部重写。本仓库（分仓版 Facet：React 19 + Mantine 9 + Vue 3 SFC + Node.js Host）目前作为公开历史与维护基线保留，用于复现原有界面、运行旧版服务或维护 `facet-core-api: 13` 客户端。

## 项目定位与系统架构

Facet 是面向浏览器的操作界面与最小化同源托管层。用户在工作台管理项目、工作区、任务、会话、模型、工具审批、文件变更与终端；所有 API/SSE 请求均由 Facet 反向代理至 Core，浏览器始终只访问单一来源。

```text
+---------+     HTTP / SSE      +---------------+     HTTP / SSE (13)     +-----------+     gRPC (28)     +---------------+
| Browser | <-----------------> |  lens-facet   | <---------------------> | lens-core | <---------------> | lens-executor |
+---------+   same-origin /api  | :4173 (Proxy) |   no CORS preflight     |   :4317   |   Pair v2 + Grant |    :50051     |
                                +---------------+                         +-----------+                   +---------------+
```

| 组件 | 仓库与默认分支 | 默认监听 | 协议版本 | 职责边界 |
| --- | --- | --- | --- | --- |
| **Facet（本仓库）** | [LensAgent/lens-facet](https://github.com/LensAgent/lens-facet)（`dev`） | `http://127.0.0.1:4173` | `facet-core-api: 13` | WebUI 静态资源与同源 `/api`、`/health` 代理 |
| Core | [LensAgent/lens-core](https://github.com/LensAgent/lens-core)（`dev`） | `http://127.0.0.1:4317` | `facet-core-api: 13` / `core-executor-rpc: 28` | 权威状态、鉴权、模型调度、上下文与工具编排 |
| Executor | [LensAgent/lens-remote-executor](https://github.com/LensAgent/lens-remote-executor)（`dev`） | `127.0.0.1:50051` | `core-executor-rpc: 28` | 文件、搜索、文件历史与 PTY 终端执行服务 |

## 核心特性与设计边界

### 强制同源反向代理

- WebUI API 客户端（[`packages/api-client`](packages/api-client)）默认不配置跨源 Base URL，所有请求均为同源相对路径，并附带 `X-Lens-Client-Kind`、`X-Lens-Browser-Fingerprint` 与 `X-Lens-Project-Id` 请求头。
- Core 不响应 CORS 预检，因此浏览器无法直连跨源 Core。无论是 Vite 开发代理（`VITE_LENS_PROXY_TARGET`）还是独立 Host 的 `core.baseUrl`，都是**服务端转发上游**，绝不是交给浏览器直连的地址。

### 客户端同步握手与状态分层

- **同步状态机**：`disconnected` → `health` → `ready` → `subscribing`（等待 SSE `subscription.ready`）→ `snapshot`（读取 Runtime Snapshot 并校验 `instance_epoch`、`state_revision`、`config_digest`、`pair_digest`、`runtime_contract_digest`）→ `synced`。遇配对阻塞进入 `pair-gate`，连续性中断时进入 `resyncing` 全量重建。
- **状态边界**：权威业务状态归 Core 所有。React Query 缓存、`connectionStore`、`navigationStore`（由 [`apps/webui/src/location.ts`](apps/webui/src/location.ts) 与 URL 深链接双向映射）以及有界 `StreamBufferStore` 均为客户端投影或瞬时状态，不重建持久化真相。

### 界面结构与混合组件层

- **Workbench 工作台**：项目/工作区选择、任务树、会话列表、对话/Trace/Context/Agents/Runs/Calls 视图、文件 Diff 预览、交互式 xterm.js 终端与中英文界面切换。
- **Control Center 控制中心**：主入口聚焦 General、Models、MCP；Advanced 折叠区保留 Runtime（Dashboard、Tasks、Agents、Calls、History、Context、Results、Runtime）、Policy、Tools 以及 API/Logs 诊断视图。
- **React + Vue 混合壳**：主体为 React 19 + Mantine 9，其中 6 个界面（`WorkspaceFrame.vue`、`WorkspaceHome.vue`、`ProjectDirectory.vue`、`ControlNavigation.vue`、`TaskComposer.vue`、`ConversationReply.vue`）为 Vue 3 SFC，通过 `VueSurface` 桥接挂载至 [`packages/ui-core/src/App.tsx`](packages/ui-core/src/App.tsx)。

### 独立托管包（`@lensagent/facet`）

- 零外部 npm 运行时依赖的纯 Node.js 服务（[`packages/facet-dist`](packages/facet-dist)），内置字符串感知 JSONC 解析器。
- 提供 WebUI 静态资源托管（发布时自动剔除 `.map` 源码映射）、未知路径回退至 `index.html`（SPA 路由支持）以及 `/api`、`/health` 反向代理（上游支持 HTTPS，需系统信任对应证书）。
- 导出 `import { assetsRoot } from '@lensagent/facet'` 供 Core 或其他网关自行托管静态文件。
- Host 自身探针挂载于 `/facet/` 下，与被代理的 Core `/health/*` 严格分离。

## 环境要求、技术栈与核心依赖

- **Node.js**：`>=24.0.0`
- **pnpm**：`11.16.0`（已在 `packageManager` 中固定）
- **Git**：克隆仓库及跨仓契约测试所需
- **CI 验证平台**：Linux x64（`ubuntu-latest`）

### 工作区包划分

| 包路径 | 包名 | 职责 |
| --- | --- | --- |
| [`apps/webui`](apps/webui) | `@lens/webui` | Vite 入口、路由/URL 深链接同步、全局样式与代理配置（[`vite.config.ts`](apps/webui/vite.config.ts)） |
| [`packages/ui-core`](packages/ui-core) | `@lens/ui-core` | React 19 + Mantine 9 组件、6 个 Vue 3 SFC 界面、Markdown、Diff 与 xterm.js 终端 |
| [`packages/domain`](packages/domain) | `@lens/domain` | `SyncController`、`connectionStore`、`navigationStore`、`StreamBufferStore` 与 Query Keys |
| [`packages/api-client`](packages/api-client) | `@lens/api-client` | 浏览器身份头、HttpOnly 配对流程、路由目录、HTTP/Artifact/SSE 客户端与请求日志 |
| [`packages/contracts-types`](packages/contracts-types) | `@lens/contracts-types` | 与 Core HTTP 协议 13 对齐的 TypeScript 线协议类型 |
| [`packages/facet-dist`](packages/facet-dist) | `@lensagent/facet` | 可独立部署的 Node.js Host（`lens-facet`）、静态资源收集脚本与配置模板 |

### 核心依赖版本（来源：工作区 `package.json`）

| 领域 | 依赖与版本 |
| --- | --- |
| 框架与 UI | `react ^19.2.0`、`react-dom ^19.2.0`、`vue ^3.5.46`、`@mantine/core ^9.5.1`、`@mantine/hooks ^9.5.1`、`lucide-react ^0.577.0`、`lucide-vue-next ^0.577.0`、`@fontsource/unifont 5.3.1` |
| 状态与数据 | `@tanstack/react-query ^5.90.0`、`zustand ^5.0.0` |
| 终端、文档与差异 | `@xterm/xterm 6.0.0`、`react-markdown ^10.1.0`、`remark-gfm ^4.0.1`、`diff 9.0.0`、`jsonc-parser ^3.3.1` |
| 构建与工程 | `vite ^8.2.0`（Rolldown 分包拆分 `mantine`/`markdown`）、`typescript ^5.9.0`、`vue-tsc ^3.3.14`、`sass ^1.108.2`、`eslint ^9.39.0` |
| 测试 | `vitest ^4.1.0`、`happy-dom ^20.14.5`、`@testing-library/react ^16.3.3`、`@testing-library/dom ^10.4.1` |

## 安装、配置与运行指南

### 1. 开发模式（Vite Dev Server + 同源代理）

```sh
git clone -b dev https://github.com/LensAgent/lens-facet.git
cd lens-facet
pnpm install --frozen-lockfile
pnpm dev
```

默认监听 `http://127.0.0.1:4173`（端口被占用时 Vite 可自动顺延）。[`apps/webui/vite.config.ts`](apps/webui/vite.config.ts) 默认将 `/api` 与 `/health` 转发至 `http://127.0.0.1:4317`。若 Core 使用其他地址，可在启动前设置 `VITE_LENS_PROXY_TARGET`：

**PowerShell**

```powershell
$env:VITE_LENS_PROXY_TARGET = 'http://127.0.0.1:4318'
pnpm dev
```

**Bash**

```bash
export VITE_LENS_PROXY_TARGET='http://127.0.0.1:4318'
pnpm dev
```

> 提示：`pnpm run build` 后执行 `pnpm run preview` 仅用于检查静态产物，不会启用开发代理，需要连接 Core 时请使用开发服务器或独立 Host。

### 2. 独立 Host 模式（编译、收集与运行）

在仓库根目录执行（先停止占用 `4173` 端口的开发服务器）：

```sh
pnpm run build:all
pnpm --filter @lensagent/facet run collect
cd packages/facet-dist
```

首次运行先将 [packages/facet-dist/config/facet.example.jsonc](packages/facet-dist/config/facet.example.jsonc) 复制为 `packages/facet-dist/config/facet.jsonc`：

```jsonc
{
  "listen": { "host": "127.0.0.1", "port": 4173 },
  "core": { "baseUrl": "http://127.0.0.1:4317" }
}
```

然后在 `packages/facet-dist` 目录运行 `pnpm start`（全局安装时直接运行 `lens-facet`）。可通过环境变量 `LENS_FACET_CONFIG` 覆盖默认配置文件路径（`config/facet.jsonc`，相对进程 `cwd` 解析）。详见 [packages/facet-dist/README.md](packages/facet-dist/README.md)。

### 3. 浏览器首次配对与连接

1. 确认 Core 已运行，并在浏览器访问当前 Facet 来源的 `/health/live` 验证同源代理连通性。
2. 打开 Facet 首页，客户端自动依次调用 `GET /api/v1/pair/status` → `POST /api/v1/pair/start` → `POST /api/v1/pair/confirm`。Core 会签发 `HttpOnly; SameSite=Strict` Cookie 并将客户端置为待审批状态，界面进入 `pair-gate` 并展示当前浏览器的 `client_id`。
3. 由 Core 管理员通过 Launcher 批准，或在 Core 的 `config/pair.json` 中找到该 `client_id`，将记录修改为 `state: "active"`、`isVerified: true`（**保留 `credentialHash` 不变**）并递增顶层 `revision`；确认赋予了所需的权限与 `project_ids`。
4. 回到 Facet 点击重试按钮即可**凭 Cookie 自动连接**，界面**没有**也不需要粘贴任何凭据。
5. 若点击设置页中的 **Forget this browser**，前端会调用 `POST /api/v1/pair/logout` 清除 Cookie，后续需在 Core 侧显式恢复或重新批准该主体。

> [!WARNING]
> 不要把 Core 管理员命令 `pnpm run pair:approve` 输出的 Token 用来“填入 Facet”——Facet 没有凭据输入框，且 `pair:approve` 会覆盖 `credentialHash`，反而会让浏览器已有的 Cookie 失效。

### 4. Host 健康检查与优雅停止

| 端点 | 方法与限制 | 说明 |
| --- | --- | --- |
| `/facet/health/live` | `GET` | Host 进程存活与元数据（`component`、`software_version`、`protocols`、`pid`、`status`） |
| `/facet/health/ready` | `GET` | 仅反映 Host 自身监听与静态资源是否就绪，**不**折叠 Core 可达性 |
| `/facet/health/shutdown` | `POST`（仅 loopback） | 返回 `202` 并优雅退出进程 |
| `/health/*` | 反向代理 | 直接转发至 Core，不代表 Facet Host 健康状态 |

### 5. 常见故障排查

| 现象 | 排查方向 |
| --- | --- |
| 页面正常打开但 `/api` 返回 `502` | 检查 Core 监听地址、Vite `VITE_LENS_PROXY_TARGET` 或 Host `core.baseUrl`（含 `http`/`https` 协议及证书信任），再直接访问 Core `/health/live` |
| 切换地址或端口后需要重新配对 | 浏览器按 Origin 隔离 Cookie 与本地状态，核对当前域名、协议与端口是否与之前一致 |
| 始终停留在 `pair-gate` | 检查 Core `config/pair.json` 中对应 `client_id` 的状态、权限与项目范围；确认未误改 `credentialHash` |
| 可以对话但文件/终端操作失败 | 检查 Core 与 Executor 之间的独立配对、目录权限与工作区路径配置 |
| 开发模式正常但独立 Host 页面过旧或报错 | 重新运行 `pnpm run build:all` 与 `pnpm --filter @lensagent/facet run collect`，并确认 `cwd` 正确 |

## 编译、测试、契约检查与扫描

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 启动 WebUI Vite 开发服务器（`127.0.0.1:4173`） |
| `pnpm run build` | 仅构建 WebUI（`apps/webui/dist`） |
| `pnpm run preview` | 静态预览 WebUI（不含 API 代理） |
| `pnpm run build:host` | 仅构建 `@lensagent/facet` Host TypeScript 源码 |
| `pnpm run build:all` | 先构建 WebUI，再构建 Host |
| `pnpm --filter @lensagent/facet run collect` | 将 `apps/webui/dist` 收集进 `packages/facet-dist` 并剔除 `.map` 源码映射 |
| `pnpm run typecheck` | 执行 `vue-tsc --noEmit`（覆盖 TS、TSX 与 Vue SFC） |
| `pnpm run lint` | 执行 `eslint .` 与 `node scripts/check-import-cycles.mjs` |
| `pnpm test` | 运行 `vitest run` 单元与组件测试 |
| `pnpm run test:contract ../lens-core` | 启动相邻 Core 源码的隔离测试夹具（使用测试授权替身，不调用真实模型）并运行 `contract-shape.test.ts` |
| `pnpm run betterleaks` | 扫描当前工作树及新增未跟踪文件（使用 `--redact --regex-engine stdlib`） |

## 相关文档、贡献指南与许可证

- [packages/facet-dist/README.md](packages/facet-dist/README.md) — 独立 Host 运行、健康检查与静态资源导出说明。
- [AGENTS.md](AGENTS.md) — 仓库级工程规则与证据边界。
- [CONTEXT.md](CONTEXT.md) — 术语表、客户端状态机与同步语义。
- [docs/2026-09-19/current-system-architecture.md](docs/2026-09-19/current-system-architecture.md) — Facet 架构快照。
- [docs/DOCUMENT-LIFECYCLE.md](docs/DOCUMENT-LIFECYCLE.md) — 文档治理与归档规则。

> 注意：`waste/` 目录仅保存历史归档资料，不作为现行实现依据。

### 贡献方式

- 新功能与面向新一代前端的贡献请提交至 **[LensAgent/lens-agent](https://github.com/LensAgent/lens-agent)**。
- 维护分仓版时请从 `dev` 创建分支。界面改动请附复现步骤、浏览器与视口尺寸、前后截图（脱敏真实会话与本地路径）以及键盘操作验证；接口改动请同步核对 `contracts-types`、`api-client`、`domain` 状态同步与 `pnpm run test:contract ../lens-core` 并注明配套 Core 提交。

### 许可证

本项目采用 [Apache License 2.0](LICENSE)，版权与第三方声明见 [NOTICE](NOTICE)。
