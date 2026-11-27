import { createPinia } from 'pinia'

// 全局唯一的 Pinia 实例：main.ts 负责挂载，路由守卫里显式传入，避免依赖安装顺序
const pinia = createPinia()

export default pinia
