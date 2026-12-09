// 全局状态入口：只导出唯一的 Pinia 实例，业务仓库按 user/chat/wish/album 分文件维护。
// 实例由 main.ts 安装，路由守卫里显式传入，避免依赖组件安装顺序。
import { createPinia } from 'pinia'

// 只创建一次，避免多实例导致各页面状态分裂
const pinia = createPinia()

export default pinia
