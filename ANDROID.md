# 安卓 App（Capacitor 壳）

## 现状

- **壳模式**：App 内 WebView 直接加载线上站 `https://newyear.dkw.ccwu.cc`（前后端同域），Cookie、WebSocket、图片上传全部零改动复用；本地 `dist` 仅作占位，不参与运行
- 包名 `cc.ccwu.newyear`，应用名「一起过新年」，当前出 **debug 版 APK**（直接可装）
- 返回键跟随网页历史，页面根部才退出应用（`MainActivity.java`）
- 加载失败（无网/5xx）由原生跳到本地兜底页 `apps/frontend/public/error.html`，一键重连（`capacitor.config.ts` 的 `server.errorPath`）
- 系统栏安全边距由 Capacitor v9 `SystemBars.insetsHandling: 'native'` 自动处理

注意：壳模式要求线上站点可用；**网页版更新即 App 内容更新**（无需重新出包），APK 只是外壳。

## 构建新 APK

1. push 到 `news` 分支且 `apps/frontend/**`、`pnpm-lock.yaml`、工作流文件有变动时，自动触发 GitHub Actions「**Android APK**」
2. 也可在 Actions 页面手动 **Run workflow**
3. 构建完成后，在该次运行页底部 **Artifacts** 下载 `newyears-debug-apk`（保留 30 天）

本机不需要 Android SDK；构建全在 GitHub 云端完成（JDK 21 + SDK 37 + Gradle 9.8.2）。

## 安装到手机

1. 把 APK 传到手机（微信/QQ 文件传输、数据线均可）
2. 安装时系统提示「未知来源应用」→ 选择允许
3. 坑：微信传输可能把后缀改成 `.apk.1`，改回 `.apk` 再装，或用 QQ/浏览器下载

## 本地改动与重新出包

- **网页端改动**：正常开发流程即可，push 后 Actions 会顺带出新外壳（可选）
- **原生/图标改动**：改 `apps/frontend/android/` 或 `resources/icon.png`、`resources/splash.png`，然后：
  ```
  pnpm --filter @newyears/frontend build
  pnpm --filter @newyears/frontend exec cap sync android
  ```
  push 触发构建。图标全套重生成：在 `apps/frontend` 下跑 `npx capacitor-assets generate --android`
- 图标/启动屏源图与制作脚本在 `apps/frontend/resources/`（`make_assets.py` 由 `icon-clean.jpg` 产出 `icon.png`/`splash.png`）

## 后续路线（本次未做）

- **正式签名 release APK**：生成 keystore → `signingConfig` + `assembleRelease`；keystore 不进仓库，走 GitHub Secrets
- **原生推送**：`@capacitor/push-notifications` + FCM；需要 Firebase 项目，且前端要接入 Capacitor 运行时才能调用插件
- **独立模式**（前端打进 APK + 后端加跨域支持）：改 `capacitor.config.ts` 的 `server` 段即可切换，后端需补 CORS 与 `SameSite=None` Cookie
