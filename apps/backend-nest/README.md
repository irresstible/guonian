# NewYears 后端 · NestJS 版（backend-nest/）

与 [backend-express/](../backend-express)（Express 版）同契约的 NestJS 实现：API 路径、响应结构、错误码、状态码完全一致，前端零改动。两者可二选一运行（都默认监听 8787），也可作为框架迁移参考对照。

## 技术栈

- **Nest 12** + `@nestjs/platform-express`（Express 5 适配器）
- **Node 24** 内置 `node:sqlite`（无原生依赖）、`ws`、`multer`、`cookie-parser`
- CommonJS 工程（`experimentalDecorators` + `emitDecoratorMetadata`），`@nestjs/cli` 构建
- 存储方案与 Express 版逐行同源：SQLite + 本地图片文件 + kv_store 短 TTL 表 + 进程内 WebSocket 广播

## 目录结构

```
backend-nest/
├── src/
│   ├── main.ts                  # 启动：过滤器 → cookie-parser → init → /api 404 → 静态托管 → listen → ws 挂载
│   ├── app.module.ts            # 根模块：装配 CommonModule + 各业务模块；multer 全局挂载（POST）
│   ├── common/                  # 公共层（@Global CommonModule）
│   │   ├── app-env.ts           # APP_ENV token 与 AppEnv{db,kv,images,broadcast,APP_ENV,JWT_SECRET}
│   │   ├── app-env.provider.ts  # FactoryProvider：开库、应用迁移、组装广播与密钥
│   │   ├── common.module.ts     # @Global：APP_ENV 与 RealtimeService 全局可注入
│   │   ├── db.ts                # D1 兼容封装（prepare/bind/all/first/run/batch）+ 迁移
│   │   ├── kv.ts / storage.ts   # 验证码表 / 图片本地存储
│   │   ├── crypto.ts / jwt.ts   # PBKDF2、SHA-256 / HS256 访问令牌
│   │   ├── cookies.ts / http.ts # 双 Cookie 读写 / readJsonObject、getUploadedFile、queryParam 等
│   │   ├── notifications.ts     # 站内通知（窗口期聚合去重）
│   │   ├── realtime.ts          # RealtimeService：ws 升级 + 广播中心
│   │   ├── auth.guard.ts        # RequireAuth / OptionalAuth（注入 req.user）
│   │   └── all-exceptions.filter.ts # 全局异常 → { ok:false, error:{code,message,details} }
│   ├── types/express.d.ts       # Request.user 类型扩展
│   └── modules/
│       ├── auth/                # 验证码、注册、登录、刷新、会话设备、资料、改密、头像、注销
│       ├── wishes/              # 祝福、多层回复、回应、@提及、弹幕
│       ├── chat/                # 好友申请、消息、已读、回应、搜索、置顶免打扰、拍一拍
│       ├── photos/              # 相册分页、上传、点赞、评论
│       ├── notifications/       # 通知列表与已读
│       ├── search/              # 全局搜索
│       ├── avatars/             # 头像公开读取
│       └── health/              # GET /api/v1/health
└── migrations/                  # 0001–0019 原样 + 0020_local_kv.sql（与 backend/ 相同）
```

## 运行

```powershell
pnpm install
pnpm dev            # nest start --watch
pnpm build          # nest build → dist/
pnpm start          # node dist/main.js
pnpm type-check     # tsc --noEmit（strict）
```

默认监听 `8787`；探活 `GET /api/v1/health`。要求 Node ≥ 24。

### 环境变量（均可选，与 Express 版一致）

| 名称             | 默认                          | 说明                            |
| ---------------- | ----------------------------- | ------------------------------- |
| `PORT`           | `8787`                        | 监听端口                        |
| `APP_ENV`        | `development`                 | `production` 不回传验证码答案   |
| `JWT_SECRET`     | 缺省生成并持久化              | JWT 签名密钥                    |
| `BASE_DIR`       | 进程工作目录                  | 定位 migrations 与 data         |
| `DATA_DIR`       | `<BASE_DIR>/data`             | SQLite、上传图片、密钥文件      |
| `MIGRATIONS_DIR` | `<BASE_DIR>/migrations`       | 迁移脚本目录                    |
| `FRONTEND_DIST`  | `<BASE_DIR>/../frontend/dist` | 存在时托管静态资源并 SPA 回退   |

## 架构要点

- **启动时序**（`main.ts`，顺序不可换）：`NestFactory.create` → 全局异常过滤器 → `server.use(cookieParser())` → `await app.init()` 注册路由 → 追加 `/api` JSON 404 中间件与 `frontend/dist` 静态托管/SPA 回退 → `app.listen` 后把 WebSocket 升级处理挂到 HTTP 服务器。
- **鉴权**：`@UseGuards(RequireAuth)` / `@UseGuards(OptionalAuth)`，守卫只验签不查库；用户挂在 `req.user`（`types/express.d.ts` 扩展）。
- **错误契约**：全局 `AllExceptionsFilter` 统一映射——`ApiError` 原样输出；Nest `NotFoundException` → `NOT_FOUND`「接口不存在：METHOD 路径」；非法 JSON → `VALIDATION_ERROR`「请求体必须是合法的 JSON」；multer 超限 → `VALIDATION_ERROR`「上传文件大小超出限制」；未知异常只记日志，对外返回 500 `INTERNAL`。
- **multipart**：multer 在 AppModule 里对全部 POST 挂载（非 multipart 请求直接放行）；控制器用 `getUploadedFile(req, 'image')` 取文件、`req.body` 取文本字段。
- **实时通道**：`RealtimeService.attach(httpServer)` 处理 `/api/v1/realtime` 升级；握手前可选鉴权，带 `userIds` 的事件只投递给对应登录连接，心跳 `ping→pong`。

## 数据说明

- 数据目录独立：`data/newyears.db` + `data/uploads/` + `data/.jwt-secret`。
- 已 seed 本地测试账号：`13800000003`（沈青禾）/ `13800000004`（陆知远），密码 `test123456`。

## 与 Express 版的差异速览

| 维度     | backend/（Express）          | backend-nest/（Nest）                    |
| -------- | ---------------------------- | ---------------------------------------- |
| 组织方式 | Router + 函数                | Controller/Module + 依赖注入             |
| 鉴权     | 中间件                       | Guard                                    |
| 错误处理 | 错误中间件                   | 全局 ExceptionFilter                     |
| 静态托管 | 挂在路由之后                 | `app.init()` 后追加中间件                |
| 其余     | 契约、SQL、存储、实时行为一致 | 同左                                     |
