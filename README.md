# 一起过新年（NewYears）

> 面向新年场景的轻量社交 Web 应用：写祝福、接龙回复、传照片、逛相册、实时聊天。
>
> 采用前后端同域部署：Vue 3 前端构建为静态资源，由 Cloudflare Workers 统一托管；业务接口、实时通道、数据库与对象存储均由 Cloudflare 平台提供。

## 1. 项目概述

NewYears 是一个可独立部署的新年主题社交应用，覆盖「表达祝福 — 浏览内容 — 建立关系 — 实时沟通」的完整闭环。

**设计目标**

- **轻量**：无独立服务器与容器，前端静态资源 + Workers 即可运行。
- **同域**：页面与 `/api` 同域部署，Cookie 鉴权无需跨域配置。
- **实时**：WebSocket 负责即时推送，轮询作为断线兜底。
- **可演进**：D1 迁移版本化，图片与短 TTL 数据分离到 KV，实时能力隔离在 Durable Objects。

**非目标**

- 不替代专业即时通讯、内容审核或大规模社交平台。
- 不提供多租户、组织权限、计费与 SLA 承诺。

## 2. 功能矩阵

| 模块     | 能力                                                                                                                                          | 登录要求                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 祝福墙   | 发布/匿名发布、图片与动图、表情回应、回复接龙、@好友、排序筛选、实时滚动                                                                      | 发布需登录，浏览公开      |
| 相册     | 服务端游标分页、缩略图、上传（前端压缩）、大图预览、照片深链、点赞、评论、下载、我的相册                                                      | 上传/互动需登录，浏览公开 |
| 聊天室   | 好友申请、资料卡、实时消息、发送失败重试、未读分割线、表情回应、引用回复、@提及、撤回、图片/贴纸、正在输入、搜索、置顶/免打扰、拍一拍冷却、已读回执 | 需登录                    |
| 通知中心 | 互动通知、未读角标、点击回跳、同目标聚合去重、实时增量更新                                                                                    | 需登录                    |
| 全局搜索 | 祝福/照片/昵称搜索、最近搜索、照片结果深链定位                                                                                                | 公开                      |
| 用户系统 | 注册、登录、找回密码、修改密码、头像与昵称、登录设备管理、会话失效                                                                            | 公开入口                  |
| 首页     | 新年倒计时、最新祝福/照片、空态引导                                                                                                           | 公开                      |
| 实时层   | 祝福、相册、聊天、通知事件广播；断线重连与轮询兜底                                                                                            | 游客可接收公开事件        |

## 3. 系统架构

```
Browser (Vue 3 SPA)
   │  HTTPS / WebSocket
   ▼
Cloudflare Worker (Hono)
   ├── /api/v1/auth          会话、验证码、密码、登录设备
   ├── /api/v1/wishes        祝福、回复、回应、@提及
   ├── /api/v1/photos        相册分页、缩略图、点赞、评论、单张深链
   ├── /api/v1/chat          好友、消息、已读、输入中、拍一拍
   ├── /api/v1/notifications 站内通知列表与已读标记
   ├── /api/v1/search        祝福与照片全局搜索
   ├── /api/v1/avatars       头像读取
   ├── /api/v1/realtime      WebSocket 升级
   └── /*                    ASSETS 静态资源（SPA 回退）
        │
        ├── D1            用户、祝福、照片、好友、消息等结构化数据
        ├── KV            图片二进制、验证码等短 TTL 数据
        └── Durable Objects
             ├── RealtimeHub  祝福/相册/聊天/通知广播与按 userIds 定向推送
             └── ChatRoom     会话级连接管理
```

**关键设计决策**

| 决策                         | 原因                                                       |
| ---------------------------- | ---------------------------------------------------------- |
| 前端与 API 同域              | Cookie 鉴权简单可靠，避免跨域与预检开销                    |
| 访问令牌 + 刷新令牌双 Cookie | 访问令牌短 TTL 降低泄露风险，刷新令牌限定路径缩小暴露面    |
| D1 存元数据、KV 存图片       | 关系查询走 D1，大二进制与长缓存走 KV，降低数据库体积与成本 |
| Durable Object 广播          | 单实例集中路由，按 `userIds` 精确投递，连接可休眠降低费用  |
| 刷新令牌轮换                 | 刷新时复用会话行并更新哈希，兼顾安全与设备列表一致性       |
| 通知聚合去重                 | 同目标短时间内的重复互动合并为一条，降低打扰与未读噪音     |
| 前端上传前压缩               | 减少带宽与 KV 占用，服务端仍做类型/大小兜底校验            |

## 4. 技术栈

| 层          | 选型                                                             |
| ----------- | ---------------------------------------------------------------- |
| 前端        | Vue 3 + TypeScript + Vite                                        |
| UI          | Element Plus + Tailwind CSS v4                                   |
| 状态 / 路由 | Pinia + Vue Router                                               |
| 后端        | Cloudflare Workers + Hono                                        |
| 存储        | D1（关系数据）、KV（图片与短 TTL 数据）、Durable Objects（实时） |
| 质量工具    | vue-tsc、tsc、ESLint、oxlint、Prettier                           |

## 5. 目录结构

```
NewYears/
├── src/                      # 前端源码
│   ├── api/                  # 接口请求与 DTO
│   ├── components/           # 通用组件
│   ├── views/                # 页面组件
│   ├── stores/               # Pinia 状态
│   ├── router/               # 路由配置与 meta 声明
│   ├── realtime/             # WebSocket 客户端
│   ├── composables/          # 组合式逻辑
│   ├── utils/                # 工具函数、本地缓存与数据迁移
│   ├── types/                # 全局类型声明
│   ├── assets/               # 静态资源
│   └── style.css             # 全局样式
├── server/                   # Cloudflare Workers 后端
│   ├── src/
│   │   ├── index.ts          # Worker 入口、路由挂载、错误兜底
│   │   ├── routes/           # Hono 路由
│   │   ├── durable/          # Durable Objects
│   │   ├── middleware/       # 鉴权等中间件
│   │   └── lib/              # JWT、KV、缓存、错误处理
│   ├── migrations/           # D1 迁移脚本（Wrangler 读取此目录）
│   ├── wrangler.jsonc        # Worker、D1、KV、DO 与静态资源绑定
│   └── .dev.vars.example     # 本地密钥模板
├── public/                   # 公共静态文件
├── env.d.ts                  # Vite 环境类型声明
└── package.json
```

## 6. 环境要求

| 依赖            | 版本 / 说明               |
| --------------- | ------------------------- |
| Node.js         | `^22.18.0` 或 `>=24.12.0` |
| pnpm            | 与仓库锁文件匹配的版本    |
| Cloudflare 账号 | 仅部署时需要              |

## 7. 本地开发

### 7.1 安装依赖

```bash
pnpm install
cd server && pnpm install
```

### 7.2 配置本地密钥

将 `server/.dev.vars.example` 复制为 `server/.dev.vars`：

```dotenv
JWT_SECRET=本地随机密钥
TURNSTILE_SECRET_KEY=可选的 Turnstile 服务端密钥
APP_ENV=development
```

生成随机密钥：

```bash
node -e "console.log(crypto.randomUUID())"
```

`.dev.vars` 已被 Git 忽略，禁止提交。

### 7.3 初始化本地数据库

```bash
cd server
pnpm db:migrate:local
```

本地数据写入 `server/.wrangler/state`，不会影响线上 D1。

### 7.4 启动后端

```bash
cd server
pnpm dev
```

默认地址：`http://127.0.0.1:8787`。探活接口：`GET /api/v1/health`。

### 7.5 启动前端

```bash
pnpm dev
```

默认地址：`http://localhost:5173`。Vite 将 `/api`（含 WebSocket 升级）代理到后端，前端无需额外配置跨域。

### 7.6 移动端联调

```bash
pnpm dev --host
```

- 手机与电脑连同一局域网后，访问 `http://<电脑局域网 IP>:5173` 即可。
- Vite 代理保持页面与接口同域；认证 Cookie 的 `Secure` 按实际请求协议判断，HTTP 局域网访问也能正常保存登录态。
- 正式环境使用 HTTPS 时会自动附加 `Secure`，无需修改配置。

## 8. 配置参考

### 8.1 环境变量

| 名称                   | 本地位置                       | 线上位置 | 说明                                     |
| ---------------------- | ------------------------------ | -------- | ---------------------------------------- |
| `JWT_SECRET`           | `.dev.vars`                    | Secret   | JWT 签名密钥，必须配置                   |
| `TURNSTILE_SECRET_KEY` | `.dev.vars`                    | Secret   | Turnstile 服务端校验，可选               |
| `APP_ENV`              | `.dev.vars` / `wrangler.jsonc` | `vars`   | 环境标识；非 `production` 时便于本地调试 |

线下 Secret 写入：

```bash
cd server
npx wrangler secret put JWT_SECRET
npx wrangler secret put TURNSTILE_SECRET_KEY
```

### 8.2 Worker 绑定

| 绑定        | 类型           | 用途                            |
| ----------- | -------------- | ------------------------------- |
| `DB`        | D1             | 业务结构化数据与图片元数据      |
| `KV`        | KV Namespace   | 图片二进制与验证码等短 TTL 数据 |
| `ASSETS`    | Fetcher        | 构建后的前端静态资源            |
| `REALTIME`  | Durable Object | 全局实时广播中心                |
| `CHAT_ROOM` | Durable Object | 聊天会话连接管理                |

## 9. 数据与存储

- **D1**：用户与资料、刷新令牌（含设备 UA/IP/最近使用时间）、祝福/回复/回应/@提及、照片（含缩略图键）/点赞/评论、好友关系、消息/回应/@提及/已读进度与客户端幂等键、站内通知（含聚合次数）、拍一拍冷却记录。
- **KV**：图片键统一为 `img:<kind>:<uuid>`，写入即不可变，便于长缓存；验证码等短 TTL 数据使用独立前缀。
- **Durable Objects**：`RealtimeHub` 负责全局广播与定向路由，`ChatRoom` 按会话隔离连接。
- **迁移规范**：只新增迁移文件，不修改已应用的历史迁移；当前迁移编号至 `0019`。本地 `pnpm db:migrate:local`，线上 `pnpm db:migrate:remote`。
- **上线顺序**：先应用线上迁移，再部署依赖新字段的 Worker 代码，避免接口因缺列报错。

## 10. API 约定

- 统一前缀：`/api/v1`。
- 鉴权：优先 `Authorization: Bearer <token>`，其次 HttpOnly Cookie；浏览器默认走 Cookie。
- 成功响应：`{ "ok": true, ... }`。
- 失败响应：`{ "ok": false, "error": { "code": "...", "message": "...", "details": ... } }`。
- 错误码用于前端分支，`message` 面向用户展示，不混用。
- 实时通道：`GET /api/v1/realtime`（WebSocket 升级）；游客可接收公开事件，登录用户按 `userIds` 定向推送。

**主要接口**

| 领域   | 接口                                                                                                             |
| ------ | ---------------------------------------------------------------------------------------------------------------- |
| 认证   | `POST /auth/register-code`、`/register`、`/login`、`/refresh`、`/logout`；`GET /auth/me`；`PATCH /auth/me`        |
| 账号   | `POST /auth/me/avatar`、`/auth/me/password`；`DELETE /auth/me`                                                   |
| 设备   | `GET /auth/sessions`；`POST /auth/sessions/revoke`、`/auth/sessions/revoke-others`                                |
| 祝福   | `GET/POST /wishes`；回复、回应、@提及等子资源                                                                     |
| 相册   | `GET /photos?before=&limit=`、`/photos/mine`、`/photos/:id`、`/photos/:id/thumb`、`/photos/:id/file`；上传/编辑/删除与点赞评论 |
| 聊天   | `GET /chat/*`；好友申请、消息、已读、输入中、拍一拍                                                              |
| 通知   | `GET /notifications`；`POST /notifications/read`                                                                 |
| 搜索   | `GET /search?q=`                                                                                                 |

- 网络容错：GET 与幂等写接口（登录/登出/刷新、已读、聊天发送）遇到连接重置或 5xx 时自动重试 2 次，退避 300ms / 900ms；其他写请求不自动重试，避免重复提交。
- 实时重连：WebSocket 断线后指数退避重连，并附加 30% 随机抖动，避免网络恢复时集中重连。
- 照片深链：相册页读取 `?photo=<id>`，目标不在已加载分页时调用 `GET /photos/:id` 补齐后打开灯箱。
- 拍一拍：`POST /chat/friends/:friendId/nudge` 有 30 秒冷却，超限返回 `429 NUDGE_TOO_FREQUENT`。
- 通知：同目标互动在窗口期内合并为一条，`count` 表示合并次数，实时事件使用 `created` / `updated` 区分新增与聚合更新。

## 11. 安全设计

| 领域        | 现状                                                                   |
| ----------- | ---------------------------------------------------------------------- |
| 密码存储    | PBKDF2-SHA256，100,000 次迭代，随机盐，常量时间比较                    |
| 会话令牌    | 访问令牌 15 分钟 + 刷新令牌 30 天；均 HttpOnly；刷新时轮换并复用同一会话行 |
| Cookie 策略 | `SameSite=Lax`；`Secure` 按实际请求协议判断（HTTPS 才加）；刷新令牌限定 `/api/v1/auth` |
| 设备管理    | 刷新令牌记录 UA/IP/最近使用时间；同设备重复登录合并；支持退出指定设备与其他设备 |
| JWT         | HS256 对称签名，密钥仅通过环境变量/Secret 注入；先验签再解析与校验过期 |
| 验证码      | 图形/算术验证码存 KV；Turnstile 可选                                   |
| 频率限制    | 登录连续失败锁定、验证码 60 秒重发限制、拍一拍 30 秒冷却              |
| 图片访问    | 聊天图片仅会话双方可读；头像与相册图片按业务规则公开或鉴权             |
| 输入校验    | 消息、评论、搜索、上传均有长度/类型/大小校验                           |
| 错误暴露    | 未知异常只记录日志；对外统一返回通用错误，不泄露堆栈                   |

**上线前建议**

- 在 Cloudflare WAF 或 Rate Limiting 中为登录、注册、验证码接口配置限流。
- 为管理端或高风险接口增加二次鉴权与审计日志。
- 定期审计依赖漏洞，并保持 Wrangler 与依赖版本更新。

## 12. 可观测性与运维

- **日志**：Worker 已开启 `observability`；本地与线上可用 `npx wrangler tail` 查看实时日志。
- **探活**：`GET /api/v1/health` 返回服务名、环境与时间。
- **发布**：构建前端后由 `wrangler deploy` 同时上传 Worker 与静态资源。
- **回滚**：使用 `npx wrangler rollback` 回退到上一个 Worker 版本。
- **备份**：建议定期执行 `npx wrangler d1 export DB --remote --output=backup.sql` 并异地保存。

## 13. 质量保障

当前质量门禁：

```bash
# 前端
pnpm type-check
pnpm lint
pnpm format
pnpm build

# 后端
cd server
pnpm type-check
npx wrangler deploy --dry-run
```

- 提交前至少通过对应端的类型检查与构建；后端部署前建议执行 `wrangler deploy --dry-run`。
- 当前仓库未内置单元测试、端到端测试与 CI 流水线；后续建议补充 Vitest/Playwright 与 GitHub Actions，并将类型检查、Lint、构建纳入必过门禁。

## 14. 构建与部署

**每次发版**

```bash
# 1. 构建前端（server 的 ASSETS 指向 ../dist）
pnpm build

# 2. 应用线上迁移（本次包含 0017 / 0018 / 0019）
cd server
pnpm db:migrate:remote

# 3. 部署 Worker 与静态资源
pnpm deploy
```

**首次部署**

1. 创建资源并把返回的 id 填入 [server/wrangler.jsonc](server/wrangler.jsonc)：

   ```bash
   cd server
   npx wrangler d1 create newyears-db
   npx wrangler kv namespace create newyears-kv
   ```

2. 应用线上迁移并写入密钥：

   ```bash
   npx wrangler d1 migrations apply DB --remote
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put TURNSTILE_SECRET_KEY
   ```

3. 在仓库根目录构建前端后部署：

   ```bash
   pnpm build
   cd server
   pnpm deploy
   ```

**部署说明**

- `assets.directory` 指向 `../dist`，只有 `/api/*` 先经过 Worker，静态资源由边缘直接返回。
- 前端与 API 同域，无需额外 CORS 配置。
- D1/KV/DO 的绑定变更需要同步修改 `wrangler.jsonc` 并重新部署。

## 15. 开发规范

- TypeScript 严格模式；类型检查通过后再提交。
- 统一错误处理：业务层抛 `ApiError`，入口 `onError` 转 JSON；前端统一抛 `ApiRequestError`。
- 注释使用中文，说明职责、数据来源与边界条件，不复述显而易见的代码。
- 组件、Store、API 按现有目录职责放置；跨层类型放在 `src/types` 与各 `api/*.ts` 的 DTO 中。
- 禁止提交 `.dev.vars`、`server/.wrangler`、`dist`、本地缓存与密钥。
- 建议使用 Conventional Commits（`feat:` / `fix:` / `docs:` / `refactor:` / `chore:`）。

## 16. 法律与合规声明

### 16.1 知识产权

- 本仓库的代码、页面文案与视觉设计（第三方依赖与素材除外）归项目所有者所有。
- Vue、Element Plus、Hono、Cloudflare 等第三方依赖遵循其各自许可证。
- 当前仓库未附带 `LICENSE` 文件，默认保留所有权利；对外分发、商用或二次开发前，请先取得书面授权并补充相应许可证。

### 16.2 数据与隐私

- 用户账号、祝福、照片、评论与聊天数据存储于 Cloudflare D1/KV/Durable Objects，仅用于提供本应用功能。
- 密码仅保存 PBKDF2 派生哈希；认证令牌通过 HttpOnly Cookie 传递，前端无法读取明文。
- 请勿上传身份证件、财务信息等敏感个人数据；用户应对其发布内容的合法性与真实性负责。
- 如需满足特定地区的数据合规要求，部署方应自行完成数据分类、留存期限与删除机制评估。

### 16.3 合规使用

- 禁止发布违法、侵权、骚扰、仇恨、恶意攻击或虚假信息。
- 禁止利用本项目进行未授权的渗透测试、压力测试、批量注册或爬取。
- 部署方应结合 Cloudflare WAF、限流与内容审核策略，满足所在地法律法规与平台要求。

### 16.4 安全披露

如发现安全漏洞，请私下联系项目维护者并提供复现步骤，请勿公开利用细节或影响其他用户。

### 16.5 免责声明

本项目按「现状」提供，不附带任何明示或暗示的担保，不承诺可用性、连续性或 SLA。因使用或无法使用本项目造成的任何直接或间接损失，项目作者不承担责任。
