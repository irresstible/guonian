# NewYears 后端 · Cloudflare Workers 版（server/）

本仓库最初的后端实现：**Cloudflare Workers + Hono**，D1 存关系数据、KV 存图片与短 TTL 数据、Durable Objects 承担实时广播。仓库现为 `apps/` 结构（[apps/frontend](../frontend) + 多后端并存：Node 版见 [backend-express](../backend-express) 与 [backend-nest](../backend-nest)），本目录保留原样、仍可独立部署，但**线上数据与 Node 版各自的 SQLite 数据互不相通**。

## 结构

```
server/
├── src/
│   ├── index.ts          # Worker 入口：挂载 /api/v1 路由、SPA 回退、错误兜底
│   ├── routes/           # Hono 路由（auth/wishes/photos/chat/notifications/search/avatars/realtime）
│   ├── durable/          # RealtimeHub（全局广播）与 ChatRoom（会话骨架）
│   ├── middleware/auth.ts# requireAuth / optionalAuth
│   └── lib/              # JWT、KV、缓存、验证码、错误处理、通知
├── migrations/           # D1 迁移 0001–0019
├── wrangler.jsonc        # Worker、D1、KV、DO 绑定；静态资源目录
└── .dev.vars.example     # 本地密钥模板（复制为 .dev.vars，勿提交）
```

## 脚本

| 命令                     | 作用                                  |
| ------------------------ | ------------------------------------- |
| `pnpm dev`               | wrangler dev（默认端口 8787）         |
| `pnpm type-check`        | tsc --noEmit                          |
| `pnpm db:migrate:local`  | 应用迁移到本地 Miniflare D1           |
| `pnpm db:migrate:remote` | 应用迁移到线上 D1（上线前必跑）       |
| `pnpm deploy`            | 部署 Worker + 静态资源                |

## 本地开发

```powershell
pnpm install
# 1. 密钥：复制 .dev.vars.example 为 .dev.vars，填入 JWT_SECRET（必填）
# 2. 初始化本地库
pnpm db:migrate:local
# 3. 启动（前端 vite 代理指向本服务的 8787）
pnpm dev
```

本地状态在 `server/.wrangler/state/`（D1/KV/DO 模拟数据，勿提交）。

## 部署

1. 首次：`npx wrangler d1 create newyears-db`、`npx wrangler kv namespace create newyears-kv`，把返回的 id 填入 `wrangler.jsonc`；再 `npx wrangler d1 migrations apply DB --remote`、`npx wrangler secret put JWT_SECRET`。
2. 日常发版：`cd apps/frontend && pnpm build`（构建产物 `apps/frontend/dist/`），然后本目录 `pnpm deploy`。
   - `wrangler.jsonc` 的 `assets.directory` 已指向 `../frontend/dist`（随目录拆分调整）；只有 `/api/*` 先经过 Worker，静态资源由边缘直接返回。
   - 上线顺序：先应用线上迁移，再部署依赖新字段的 Worker 代码。
3. 回滚 `npx wrangler rollback`；日志 `npx wrangler tail`；备份建议 `npx wrangler d1 export DB --remote --output=backup.sql`。

## 与 Node 版后端（backend/、backend-nest/）的关系

- 三者 API 契约一致（同一路径、响应结构、错误码），前端零改动即可切换。
- 本版用平台托管能力：D1 = 关系数据；KV = 图片二进制（键 `img:<kind>:<uuid>`）+ 验证码短 TTL；DO `RealtimeHub` = 全局广播/定向推送、`ChatRoom` = 会话连接骨架。
- Node 版用 SQLite + 本地文件 + ws 进程内广播等价实现同一套迁移（0001–0019 沿用，0020 仅 Node 版需要）。
- 安全设计（PBKDF2 密码、双 Cookie 会话、通知聚合、拍一拍冷却等）三版一致，详细说明见各仓库 README 与原整仓文档（git 历史中的 frontend/README.md 第 10–12 节）。
