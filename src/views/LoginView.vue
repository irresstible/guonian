<script setup lang="ts">
// useRouter / useRoute：登录成功后跳转，并读取 redirect 参数回跳原页面
import { useRoute, useRouter } from 'vue-router'
// 背景图经 Vite 处理成最终 URL 字符串
import loginBg from '@/assets/img/login.jpg'
// 登录表单：独立的表单组件，登录页只负责布局与回跳
import LoginForm from '@/components/LoginForm.vue'
// 认证页统一布局：背景图 + 半透明卡片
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
  <AuthLayout :background="loginBg">
    <!-- 表单主体：标题、字段、登录按钮 -->
    <LoginForm @success="handleSuccess" />

    <!-- 快捷跳转：找回密码 / 注册 / 返回首页 -->
    <template #footer>
      <div
        class="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-[#576b95]"
      >
        <RouterLink to="/forgot-password" class="no-underline">找回密码</RouterLink>
        <span class="text-gray-300">|</span>
        <RouterLink to="/register" class="no-underline">立即注册</RouterLink>
        <span class="text-gray-300">|</span>
        <RouterLink to="/" class="no-underline">返回首页</RouterLink>
      </div>
    </template>
  </AuthLayout>
</template>
