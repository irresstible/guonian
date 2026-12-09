import 'vue-router'

// 扩展路由 meta 类型：路由表与守卫里都能获得类型提示，避免手写断言
declare module 'vue-router' {
  interface RouteMeta {
    // 浏览器标题
    title?: string
    // 需要登录才能访问
    requiresAuth?: boolean
    // 仅未登录可访问（登录、注册、找回密码）
    guestOnly?: boolean
  }
}
