import type { RouteRecordRaw } from 'vue-router'

// 路由表：统一使用动态导入，Vite 会按页面拆分 chunk
// meta.requiresAuth：需要登录；meta.guestOnly：仅未登录可访问；meta.title：浏览器标题
export const routes: RouteRecordRaw[] = [
  {
    path: '/',
    // 别名：访问 /home 时同样渲染首页，不用再单独写一条重定向
    alias: '/home',
    name: 'home',
    component: () => import('@/views/HomeView.vue'),
    meta: { title: '首页' },
  },
  {
    path: '/wish',
    name: 'wish',
    component: () => import('@/views/BrachahView.vue'),
    meta: { title: '祝福墙' },
  },
  {
    path: '/chat',
    name: 'chat',
    component: () => import('@/views/ChatView.vue'),
    // 聊天需要好友与账号，未登录时由全局守卫跳转登录页
    meta: { title: '聊天室', requiresAuth: true },
  },
  {
    path: '/album',
    name: 'album',
    component: () => import('@/views/AlbumView.vue'),
    // 相册公开浏览，未登录也能查看；上传/编辑/删除在页面内按登录状态限制
    meta: { title: '相册' },
  },
  {
    path: '/search',
    name: 'search',
    component: () => import('@/views/SearchView.vue'),
    // 全局搜索公开祝福与照片，游客也可使用
    meta: { title: '搜索' },
  },
  {
    path: '/user',
    name: 'user',
    component: () => import('@/views/UserCentre.vue'),
    meta: { title: '用户中心', requiresAuth: true },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { title: '登录', guestOnly: true },
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('@/views/RegisterView.vue'),
    meta: { title: '注册', guestOnly: true },
  },
  {
    path: '/forgot-password',
    name: 'forgot-password',
    component: () => import('@/views/ForgotPasswordView.vue'),
    meta: { title: '找回密码', guestOnly: true },
  },
  {
    // 404：未匹配到任何路由时渲染，alias 让 /404 也可直接访问
    path: '/:pathMatch(.*)*',
    alias: '/404',
    name: 'not-found',
    component: () => import('@/views/NotFoundView.vue'),
    meta: { title: '页面未找到' },
  },
]
