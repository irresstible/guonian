# NewYears 前端（frontend/）

面向新年场景的轻量社交 Web 应用前端：写祝福、接龙回复、传照片、逛相册、实时聊天。

- **技术栈**：Vue 3 + TypeScript + Vite + Pinia + Vue Router + Element Plus + Tailwind CSS v4（包管理 pnpm）
- **对接后端**：仓库内任一后端（[backend-express](../backend-express)、[backend-nest](../backend-nest)，或 Cloudflare 版 [backend-workers](../backend-workers)）——三者 API 契约一致，前端零改动
- 整仓概览见根目录 [README](../README.md)

## 目录结构

```
frontend/
├── src/
│   ├── api/          # 接口请求与 DTO（相对路径 /api/v1，见 http.ts 的 API_PREFIX）
│   ├── components/   # 通用组件（AppIcon、CountdownUnits、AppTabBar 等）
│   ├── views/        # 页面组件（祝福墙、相册、聊天、用户中心、认证页等）
│   ├── stores/       # Pinia 状态（user、wish、album、chat、notifications）
│   ├── router/       # 路由配置与 meta 声明
│   ├── realtime/     # WebSocket 客户端（断线指数退避重连 + 30% 抖动）
│   ├── composables/  # 组合式逻辑（useChatUi 等）
│   ├── utils/        # 工具函数、本地缓存与旧数据迁移
│   ├── types/        # 全局类型声明
│   ├── assets/       # 静态资源
│   └── style.css     # 全局样式与设计令牌（「暖瓷」主题）
├── public/           # 原样拷贝的静态文件（_headers、robots.txt、sitemap.xml、og-image 等）
├── 原型/             # 设计原型稿（如 整体布局重设计方案.html）
└── vite.config.ts
```

## 本地开发

```powershell
pnpm install
pnpm dev
```

- 默认地址 `http://localhost:5173`；Vite 把 `/api`（含 WebSocket 升级）代理到 `http://127.0.0.1:8787`，页面与接口同域，Cookie 鉴权无需跨域配置。
- 两个 Node 版后端都默认监听 8787，先启动其中一个即可；Cloudflare 版用 `cd apps/backend-workers && pnpm dev`。
- 移动端联调：`pnpm dev --host`，手机访问 `http://<电脑局域网IP>:5173`；认证 Cookie 的 `Secure` 按实际请求协议判断，HTTP 局域网访问也能保持登录态。
- 本地联调测试账号（Node 版后端 seed 数据，见对应后端 README）：`13800000003` / `13800000004`，密码 `test123456`；图形验证码走后端 `/api/v1/auth/captcha` 返回的 `demoAnswer`。

## 脚本

| 命令            | 作用                                          |
| --------------- | --------------------------------------------- |
| `pnpm dev`      | 开发服务器                                    |
| `pnpm build`    | 类型检查 + 产物构建（输出 `dist/`）           |
| `pnpm preview`  | 本地预览构建产物                              |
| `pnpm type-check` | vue-tsc 全量类型检查                        |
| `pnpm lint`     | oxlint + eslint（带 `--fix`）                 |
| `pnpm format`   | Prettier 格式化 `src/`（semi=false / singleQuote / printWidth=100） |

## 要点与约定

- **API 基址**：统一相对路径 `/api/v1`（`src/api/http.ts`），实时通道为同域 `GET /api/v1/realtime` 的 WebSocket 升级。
- **网络容错**：GET 与幂等写接口（登录/登出/刷新、已读、聊天发送）遇连接重置或 5xx 自动重试 2 次（退避 300ms/900ms）；其余写请求不自动重试。
- **实时重连**：WebSocket 断线后指数退避重连并加 30% 随机抖动；轮询作为兜底。
- **Element Plus 按需加载**：unplugin-auto-import / unplugin-vue-components 自动生成 `src/auto-imports.d.ts` 与 `src/components.d.ts`（不要手改）。
- **发布**：构建产物 `dist/` 由 Node 版后端直接托管（SPA 回退），或由 `server/` 的 Workers ASSETS 托管；`public/_headers` 为 Cloudflare 部署提供 `/assets/*` 一年不可变缓存。
- 提交前至少跑过 `pnpm type-check` 与 `pnpm build`。
