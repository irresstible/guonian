<script setup lang="ts">
// useRouter / useRoute：登录成功后跳转，并读取 redirect 参数回跳原页面
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
// 登录表单：独立的表单组件，登录页只负责布局与回跳
import LoginForm from '@/components/auth/LoginForm.vue'
// 认证页统一布局：分栏式（桌面品牌栏 + 表单区）
import AuthLayout from '@/components/layout/AuthLayout.vue'

const router = useRouter()
// 当前路由：读取守卫写入的 redirect 参数
const route = useRoute()

// 登录上下文：从需要登录的页面跳来时，告诉用户登录后能回到哪里
const PATH_NAMES: Record<string, string> = {
  '/wish': '祝福墙',
  '/chat': '聊天室',
  '/album': '相册',
  '/user': '用户中心',
}
const loginHint = computed(() => {
  const target = typeof route.query.redirect === 'string' ? route.query.redirect : ''
  const path = target.split('?')[0] ?? ''
  return PATH_NAMES[path] ? `登录后继续访问${PATH_NAMES[path]}` : ''
})

// 登录成功后按 redirect 回跳，没有则回首页
const handleSuccess = () => {
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/'
  router.push(redirect)
}
</script>

<template>
  <AuthLayout>
    <!-- 表单主体：标题、上下文提示、字段、登录按钮 -->
    <LoginForm :context="loginHint" @success="handleSuccess" />

    <!-- 快捷跳转：找回密码 / 注册 / 返回首页 -->
    <template #footer>
      <div
        class="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-ink-500"
      >
        <RouterLink to="/forgot-password" class="no-underline hover:text-accent-strong">
          找回密码
        </RouterLink>
        <span class="text-ink-200">|</span>
        <RouterLink to="/register" class="no-underline hover:text-accent-strong"
          >立即注册</RouterLink
        >
        <span class="text-ink-200">|</span>
        <RouterLink to="/" class="no-underline hover:text-accent-strong">返回首页</RouterLink>
      </div>
    </template>
  </AuthLayout>
</template>
