# NewYears

> **版本关系**：本分支（`news`）是当前设计与开发主线；另一版设计（Vue3 + JS 双后端）存档于 [`legacy/old-design`](https://github.com/irresstible/guonian/tree/legacy/old-design)（tag `v1.0.0`）。两版历史独立、并行维护，互不合并。

新年主题轻量社交应用（祝福墙 / 相册 / 实时聊天 / 通知），monorepo，`apps/` 下按应用拆分，每个应用各有独立 README。

| 目录 | 内容 | 技术栈 | 包名 |
| --- | --- | --- | --- |
| `apps/frontend/` | 前端应用 | Vue3 + Vite + Pinia + element-plus + tailwind4 | `@newyears/frontend` |
| `apps/backend-express/` | **Express 版后端** | Node 24、Express 5、node:sqlite、ws、multer | `@newyears/backend-express` |
| `apps/backend-nest/` | **NestJS 版后端**（与 Express 版同契约，二选一） | Node 24、Nest 12、node:sqlite、ws、multer | `@newyears/backend-nest` |
| `apps/backend-workers/` | 旧 Cloudflare Workers 版后端（保留备用） | wrangler、D1、KV、DO | `@newyears/backend-workers` |

## 命名规范

- **目录**：`apps/<domain>`（domain 用 kebab-case：`frontend`、`backend-express`、`backend-nest`、`backend-workers`）；新增应用一律放 `apps/` 下。
- **包名**：一律 `@newyears/<kebab-case>`，与目录名保持一致。
- **前端文件**：组件 `PascalCase.vue`；composable `useXxx.ts`（camelCase）；api/store/router 按领域单词小写；类型放 `src/types` 与各 `api/*.ts`。
- **后端文件**：工具与库文件小写单词（`crypto.ts`、`realtime.ts`）；Nest 类文件用 `.controller/.module/.service/.guard/.filter` 后缀；数据库迁移 `NNNN_<snake_case>.sql` 递增编号，不修改历史迁移。
- **代码内标识符**：类型/类 PascalCase，常量 SCREAMING_SNAKE_CASE，其余 camelCase；错误码统一 SCREAMING_SNAKE_CASE（如 `VALIDATION_ERROR`）。
- **提交信息**：Conventional Commits（`feat:` / `fix:` / `refactor:` / `docs:` / `chore:`），scope 用应用名（如 `feat(backend-nest):`）。
- 代码风格由 `.editorconfig`、`.prettierrc.json`、eslint/oxlint 约束；两个 Node 后端当前仅 `tsc --noEmit`（strict）作门禁。

## 本地开发

```powershell
# 前端
cd apps/frontend
pnpm install
pnpm dev            # /api 代理到 http://127.0.0.1:8787，含 WebSocket

# 后端二选一（都监听 8787）
cd apps/backend-express    # Express 版：pnpm install && pnpm dev
cd apps/backend-nest       # NestJS 版：pnpm install && pnpm dev

# Cloudflare 版（独立安装，不在根 workspace 内）
cd apps/backend-workers
pnpm install && pnpm dev
```

- 仓库根是 pnpm workspace（`pnpm-workspace.yaml` 收录 frontend / backend-express / backend-nest，lockfile 在根）；`backend-workers` 保持独立安装与独立 lockfile。
- 本地联调测试账号（两个 Node 版后端均已 seed）：`13800000003`（沈青禾）/ `13800000004`（陆知远），密码 `test123456`。
- 三个后端的 API 契约完全一致，前端零改动即可切换；各自的数据互不相通。

## 各应用细节

见对应 README：[frontend](apps/frontend/README.md) · [backend-express](apps/backend-express/README.md) · [backend-nest](apps/backend-nest/README.md) · [backend-workers](apps/backend-workers/README.md)。

## 部署

- Node 版：`pnpm build` 后 `pnpm start`（生产默认托管 `apps/frontend/dist` 并 SPA 回退；可用 `FRONTEND_DIST` 等环境变量覆盖）。
- Cloudflare 版：`cd apps/backend-workers && pnpm deploy`（上线前照旧 `wrangler d1 migrations apply DB --remote`）。
