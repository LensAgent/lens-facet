# lens-facet

> **新版入口：[Lens Agent](https://github.com/LensAgent/lens-agent)**。新版工作台和后端在同一仓库开发。本页介绍分仓版 Facet，适合复现原有界面、运行旧版服务和维护 HTTP 协议 13 的客户端。

Facet 是 Lens 的浏览器工作台。你可以在这里配对设备、选择项目与工作区、配置模型、发起对话、跟踪工具调用、查看文件变更和使用终端。浏览器连接 Facet，Facet 将同源请求转给 Core。

## 先选运行方式

| 需求 | 运行方式 |
| --- | --- |
| 修改界面并即时查看 | Vite 开发服务器，运行 `pnpm dev` |
| 本地运行编译后的完整工作台 | 构建 WebUI 和 Node.js Host，再收集静态资源 |
| 只检查静态页面构建 | `pnpm build` 后运行 `pnpm preview`，不要依赖开发代理 |

完整环境还需要 [Core](https://github.com/LensAgent/lens-core) 提供模型、会话和授权服务，以及 [Executor](https://github.com/LensAgent/lens-remote-executor) 提供文件和终端能力。请使用三个仓库的 `dev` 分支。Facet 与 Core 使用 HTTP 协议 13，Core 再通过 RPC 28 联系 Executor。

## 安装并启动开发服务器

准备 Git、Node.js 24 或更新版本，以及 pnpm 11.16.0。从工作区根目录安装所有本地包。

```sh
git clone -b dev https://github.com/LensAgent/lens-facet.git
cd lens-facet
pnpm install --frozen-lockfile
pnpm dev
```

打开终端打印的地址，通常为 [http://localhost:4173](http://localhost:4173)。端口占用时 Vite 可以选择其他端口。[开发配置](apps/webui/vite.config.ts) 将 `/api` 和 `/health` 转发到 `http://127.0.0.1:4317`。若 Core 使用其他端口，请在启动前指定目标，例如在 PowerShell 中运行以下命令。

```powershell
$env:VITE_LENS_PROXY_TARGET = 'http://127.0.0.1:4318'
pnpm dev
```

## 从首次连接到第一条消息

1. 确认 Core 已初始化并运行。用当前 Facet 地址打开 `/health/live`，检查同源代理是否能到达 Core。
2. 在工作台发起连接，将显示的客户端身份交给 Core 管理员核对。管理员在 **Core 根目录**运行 `pnpm run pair:approve -- --client "<CLIENT_ID>"`，将输出的凭据私下交回该浏览器。
3. 默认审批仅有项目读取权限。需要创建项目、配置模型或运行任务时，请管理员配置相应权限。仅对完全可信的管理设备考虑 Core 的 `--strong-trust` 选项。
4. 确认模型提供商、模型 ID、上下文窗口与最大输出量均已配置。创建或打开一个项目，选择已有授权的工作区，发起对话。先测试文本回复，再试读文件或打开终端。
5. 请求停在审批阶段时，核对当前设备、项目和操作内容。浏览器已获授权并不代表 Core 已配对 Executor，也不代表指定目录已获准访问。

### 常见问题

| 现象 | 排查顺序 |
| --- | --- |
| 页面能打开，接口返回 502 | 对照 Core 的监听地址、代理目标和 HTTP/HTTPS 协议，再直接检查 Core 的 `/health/live` |
| 切换地址后要求重新配对 | 核对浏览器配置文件、域名和端口。浏览器按来源隔离本地状态 |
| 消息可发送，但文件或终端失败 | 检查 Core 到 Executor 的连接、执行端权限和工作区路径 |
| 开发模式正常，Host 页面缺失或过旧 | 重新构建 WebUI 并执行 `collect`，检查启动目录 |

## 编译并运行独立 Host

在仓库根目录执行下列命令。先停止占用 4173 端口的开发服务器。

```sh
pnpm run build:all
pnpm --filter @lensagent/facet run collect
cd packages/facet-dist
```

首次使用时将 [配置模板](packages/facet-dist/config/facet.example.jsonc) 复制为同目录的 `facet.jsonc`，保留已有配置。设置 `listen.host`、`listen.port` 和 `core.baseUrl`，然后在 `packages/facet-dist` 内运行 `pnpm start`。

`build:all` 编译 WebUI 和 Host，`collect` 将 `apps/webui/dist` 的页面与资源复制到 Host 包并排除源码映射。Host 同时提供静态资源和反向代理。可以用 `LENS_FACET_CONFIG` 指定配置文件。Core 使用 HTTPS 时，Host 所在机器需要信任相应证书。详见 [Host 说明](packages/facet-dist/README.md)。

## 技术栈与目录

| 位置 | 用途 |
| --- | --- |
| [apps/webui](apps/webui) | Vite、TypeScript、React 19 入口、导航和样式 |
| [packages/ui-core](packages/ui-core) | Mantine 组件、Markdown、差异视图和 xterm.js 终端。工作区也保留 Vue 3 依赖和工具链 |
| [packages/domain](packages/domain) | 工作台状态与事件同步，配合 Zustand 和 TanStack Query |
| [packages/api-client](packages/api-client) | 浏览器身份、HTTP 请求和连接处理 |
| [packages/contracts-types](packages/contracts-types) | 与 Core 对齐的数据类型 |
| [packages/facet-dist](packages/facet-dist) | Node.js Host、代理和静态资源收集 |

## 测试和贡献

```sh
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run test:contract ../lens-core
```

契约测试需要已安装依赖的相邻 Core 源码。脚本启动隔离的测试服务，使用测试授权替身，不调用真实模型。它能验证接口配合，不能替代真实设备配对和浏览器操作。

从 `dev` 创建分支。界面改动请附复现步骤、浏览器和视口尺寸、前后截图以及键盘操作结果。接口改动请同时检查类型、客户端、状态同步和契约测试，注明配套 Core 提交。截图和日志请移除真实会话、凭据与本地路径。

新功能和面向新版的贡献请前往 [Lens Agent](https://github.com/LensAgent/lens-agent)。维护分仓版时请阅读 [贡献与工程规则](AGENTS.md)，在提交说明中列出影响范围和已运行的检查。

## 许可

本仓库采用 [Apache License 2.0](LICENSE)。第三方组件保留各自的许可条款，相关声明见 [NOTICE](NOTICE)。
