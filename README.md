# 一起过新年（NewYears）

一个面向新年氛围的轻量社交 Web 应用，支持发布祝福、上传照片、实时聊天和匿名互动。

## 技术栈

- **前端**：Vue 3 + TypeScript + Vite
- **UI**：Element Plus + Tailwind CSS v4
- **状态管理**：Pinia
- **路由**：Vue Router
- **后端**：Cloudflare Workers（TypeScript）
- **数据库 / 存储**：Cloudflare D1（关系数据）、KV（图片二进制与验证码）、Durable Objects（实时）

## 项目结构

```
NewYears/
├── src/                    # 前端源码
│   ├── api/                # API 请求封装
│   ├── components/         # 通用组件
│   ├── views/              # 页面组件
│   ├── stores/             # Pinia 状态管理
│   ├── router/             # 路由配置
│   ├── assets/             # 静态资源
│   └── style.css           # 全局样式
├── server/                 # Cloudflare Workers 后端
│   ├── src/
│   │   ├── index.ts        # Worker 入口
│   │   ├── routes/         # API 路由
│   │   ├── migrations/     # D1 数据库迁移
│   │   └── ...
│   └── wrangler.jsonc      # Wrangler 配置
├── public/                 # 公共静态文件
└── package.json
```

## 快速开始

### 安装依赖

```bash
pnpm install
cd server && pnpm install
```

### 启动前端开发服务器

```bash
pnpm dev
```

默认地址：`http://localhost:5173`

### 启动后端 Worker 开发服务器

```bash
cd server
pnpm dev
```

默认地址：`http://127.0.0.1:8787`

前端会将 `/api` 请求代理到后端 Worker。

### 构建生产版本

```bash
pnpm build
```

### 类型检查

```bash
npx vue-tsc --build --force
```

## 主要功能

- 祝福墙：发布新年祝福，支持表情回应
- 新年相册：上传照片、查看大图
- 聊天室：实时聊天
- 用户系统：注册、登录、找回密码
- 匿名发布：可匿名发送祝福和照片

## 说明

- 本项目为前后端分离结构，前端基于 Vite，后端基于 Cloudflare Workers。
- 数据库迁移脚本位于 `server/src/migrations/`，本地开发时 D1 使用 Wrangler 本地状态。
- 生产环境需先执行 `wrangler d1 create newyears-db` 与 `wrangler kv namespace create newyears-kv`，把返回的 id 填入 [server/wrangler.jsonc](server/wrangler.jsonc)，再执行 `wrangler d1 migrations apply DB --remote`，并通过 Cloudflare Dashboard 配置环境变量与密钥。
