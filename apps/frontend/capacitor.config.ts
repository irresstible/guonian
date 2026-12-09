import type { CapacitorConfig } from '@capacitor/cli'

/**
 * 安卓壳配置（壳模式）：WebView 直接加载线上站点。
 * 线上前端与 API 同域（newyear.dkw.ccwu.cc），Cookie / WebSocket / 图片全部无需跨域改造；
 * 本地 dist 仅作为 webDir 占位（cap add/sync 需要），壳模式实际不使用本地页面资产。
 */
const config: CapacitorConfig = {
  appId: 'cc.ccwu.newyear',
  appName: '一起过新年',
  webDir: 'dist',
  server: {
    url: 'https://newyear.dkw.ccwu.cc',
    // 主页面加载失败（无网/5xx）时，原生侧自动跳到本地资产里的兜底页
    errorPath: 'error.html',
  },
  android: {
    allowMixedContent: false,
  },
  plugins: {
    SystemBars: {
      // 站点未声明 viewport-fit=cover，交给原生侧自动处理系统栏安全边距
      insetsHandling: 'native',
    },
  },
}

export default config
