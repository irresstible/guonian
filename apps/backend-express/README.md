# NewYears 后端 · Express 版（backend/）

用 **Express 5 + Node 24** 重写的后端服务：API 契约与原 Cloudflare Workers 版（[backend-workers/](../backend-workers)）完全一致——路径、响应结构、错误码、状态码逐一对齐，前端零改动。另有同契约的 NestJS 版见 [backend-nest/](../backend-nest)。

## 技术方案（与 Workers 版的对应关系）

| 原方案                | Express 版实现                                                         |
| --------------------- | ---------------------------------------------------------------------- |
| Cloudflare D1         | Node 内置 `node:sqlite`（`src/lib/db.ts` 提供 D1 兼容封装）             |
| KV 图片二进制         | 本地文件 `data/uploads/`，SQLite 只存键与 MIME                         |
| KV 验证码（短 TTL）   | SQLite `kv_store` 表（迁移 `0020_local_kv.sql`）                       |
| Durable Object 实时广播 | `ws` 库进程内 WebSocket hub（`/api/v1/realtime` 升级，`userIds` 定向推送，心跳 ping→pong） |
| ASSETS 静态托管       | 构建后的 `frontend/dist` 存在时由 Express 托管 + SPA 回退              |

- 数据库文件 `data/newyears.db`（WAL），启动时自动按文件名顺序应用 `migrations/*.sql`（0001–0019 沿用原 D1 迁移 + 0020 新增）；若库里有 `d1_migrations` 表（原 Miniflare 状态），会继承其记录避免重复执行。
- JWT 密钥：优先环境变量 `JWT_SECRET`；缺省时生成 48 字节随机值并持久化到 `data/.jwt-secret`，重启不失效。
- 密码仍为 PBKDF2-SHA256 + 随机盐 + 常量时间比较；刷新令牌只存 SHA-256 哈希。

## 目录结构

```
backend/
├── src/
│   ├── index.ts            # 入口：挂载路由、/api 404、静态托管、错误中间件、ws 升级
│   ├── lib/
│   │   ├── db.ts           # D1 兼容封装（prepare/bind/all/first/run/batch）+ 迁移
│   │   ├── env.ts          # AppEnv{db,kv,images,broadcast,APP_ENV,JWT_SECRET} 与 Ctx
│   │   ├── kv.ts           # kv_store 表：验证码等短 TTL 数据
│   │   ├── storage.ts      # 图片本地文件存储（键 img:<kind>:<uuid>）
│   │   ├── crypto.ts       # PBKDF2/SHA-256/Base64Url（Web Crypto）
│   │   ├── jwt.ts          # HS256 访问令牌
│   │   ├── cookies.ts      # ny_access / ny_refresh 双 Cookie
│   │   ├── http.ts         # readJsonObject/getUploadedFile/queryParam/公共缓存头/multer
│   │   ├── notifications.ts# 站内通知写入与聚合去重
│   │   └── realtime.ts     # 进程内 WebSocket 广播中心
│   ├── middleware/auth.ts  # requireAuth / optionalAuth
│   └── routes/             # auth / wishes / photos / chat / notifications / search / avatars
└── migrations/             # 0001–0019 原样 + 0020_local_kv.sql
```

## 运行

```powershell
pnpm install
pnpm dev            # tsx watch（开发）
pnpm build          # tsc 产物到 dist/
pnpm start          # node dist/index.js
```

默认监听 `8787`（与 frontend 的 Vite 代理目标一致），探活：`GET /api/v1/health`。
要求 Node ≥ 24（`node:sqlite` 内置模块）。

### 环境变量（均可选）

| 名称             | 默认                          | 说明                                        |
| ---------------- | ----------------------------- | ------------------------------------------- |
| `PORT`           | `8787`                        | 监听端口                                    |
| `APP_ENV`        | `development`                 | `production` 时不回传验证码答案             |
| `JWT_SECRET`     | 缺省生成并持久化              | JWT 签名密钥                                |
| `BASE_DIR`       | 进程工作目录                  | 定位 migrations 与 data                     |
| `DATA_DIR`       | `<BASE_DIR>/data`             | 数据库、上传图片、密钥文件所在目录          |
| `MIGRATIONS_DIR` | `<BASE_DIR>/migrations`       | 迁移脚本目录                                |
| `FRONTEND_DIST`  | `<BASE_DIR>/../frontend/dist` | 存在时托管静态资源并 SPA 回退               |

### 校验

```powershell
pnpm type-check     # tsc --noEmit（strict）
pnpm build
```

## 数据说明

- 数据目录独立于其他后端：`data/` 下为 Express 版自己的库与图片。
- 已 seed 本地测试账号：`13800000003`（沈青禾）/ `13800000004`（陆知远），密码 `test123456`。
- 上传图片落在 `data/uploads/`，删除对应记录时同步清理文件。

## 实时通道

- 升级路径固定 `/api/v1/realtime`；握手前做可选鉴权（`Authorization: Bearer` 优先，其次 `ny_access` Cookie），游客为 null。
- 事件 `{ type, action, actor, userIds?, data }`：带 `userIds` 只投递给对应登录连接；游客只收公开事件。
- 客户端心跳 `ping` → 服务端回 `pong`。
