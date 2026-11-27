import { createRouter, createWebHistory } from 'vue-router'
import pinia from '@/stores'
import { useUserStore } from '@/stores/user'
import { routes } from './routes'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  // 前进后退恢复原位置，新页面回到顶部
  scrollBehavior: (_to, _from, savedPosition) => savedPosition ?? { top: 0 },
})

// 全局前置守卫：只处理登录态，业务权限留在页面/接口层
router.beforeEach(async (to) => {
  const user = useUserStore(pinia)

  // 首次导航先向服务端确认会话（Cookie 可能仍然有效）
  await user.ensureReady()

  // 受保护页面：未登录时带上去向地址，登录成功后原路返回
  if (to.meta.requiresAuth && !user.isLoggedIn) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }

  // 登录/注册等页面：已登录用户不再重复进入
  if (to.meta.guestOnly && user.isLoggedIn) {
    return { path: '/' }
  }

  return true
})

// 全局后置钩子：统一维护浏览器标题
router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · 一起过新年` : '一起过新年'
})

export default router
