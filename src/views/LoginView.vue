<script setup lang="ts">
// useRouter / useRoute：登录成功后跳转，并读取 redirect 参数回跳原页面
import { useRoute, useRouter } from 'vue-router'
// 登录表单：独立的表单组件，登录页只负责布局与回跳
import LoginForm from '@/components/LoginForm.vue'
// 认证页统一布局：分栏式（桌面品牌栏 + 表单区）
import AuthLayout from '@/components/AuthLayout.vue'

const router = useRouter()
// 当前路由：读取守卫写入的 redirect 参数
const route = useRoute()

// 登录成功后按 redirect 回跳，没有则回首页
const handleSuccess = () => {
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/'
  router.push(redirect)
}
</script>

<template>
  <AuthLayout>
    <!-- 表单主体：标题、字段、登录按钮 -->
    <LoginForm @success="handleSuccess" />

    <!-- 快捷跳转：找回密码 / 注册 / 返回首页 -->
    <template #footer>
      <div
        class="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-ink-500"
      >
        <RouterLink to="/forgot-password" class="no-underline hover:text-accent-strong">
          找回密码
        </RouterLink>
        <span class="text-ink-200">|</span>
        <RouterLink to="/register" class="no-underline hover:text-accent-strong">立即注册</RouterLink>
        <span class="text-ink-200">|</span>
        <RouterLink to="/" class="no-underline hover:text-accent-strong">返回首页</RouterLink>
      </div>
    </template>
  </AuthLayout>
</template>
