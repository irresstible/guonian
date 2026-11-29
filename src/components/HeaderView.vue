<script setup lang="ts">
// computed：计算右侧显示的昵称
// ref：记录是否已下滑超过阈值
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
// useRouter：退出登录后回首页
import { useRouter } from 'vue-router'
// ElMessage：退出登录提示
import { ElMessage } from 'element-plus'
// 登录态与个人资料
import { useUserStore } from '@/stores/user'

const router = useRouter()
const user = useUserStore()

// 优先显示昵称，未设置时退回账号
const displayName = computed(() => user.profile.nickname || user.account)
// 没有头像时用展示名首字占位
const initial = computed(() => displayName.value.slice(0, 1) || '我')

// 退出登录：服务端吊销会话并清除本地状态，然后回首页
const handleLogout = async () => {
  await user.logout()
  ElMessage.success('已退出登录')
  router.push('/')
}

// 下滑超过这个距离后，顶部栏吸顶并加背景和阴影
const THRESHOLD = 60
const scrolled = ref(false)

const handleScroll = () => {
  scrolled.value = window.scrollY > THRESHOLD
}

onMounted(() => {
  window.addEventListener('scroll', handleScroll, { passive: true })
  // 刷新时可能已经在页面中部，先同步一次状态
  handleScroll()
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', handleScroll)
})
</script>

<template>
  <!-- 顶部栏只保留品牌与账号入口，页面导航统一放到右侧悬浮栏 -->
  <header
    class="sticky top-0 z-50 px-4 transition-colors duration-300"
    :class="scrolled ? 'bg-white/65 shadow-md backdrop-blur' : 'bg-transparent'"
  >
    <div class="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4">
      <!-- 品牌区：点击回到首页 -->
      <RouterLink to="/" class="flex shrink-0 items-center gap-2.5 no-underline" aria-label="返回首页">
        <img
          src="@/assets/img/logo.jpg"
          alt="一起过新年 logo"
          class="h-10 w-10 rounded-full object-cover"
        />
        <span class="text-base font-semibold tracking-wide text-ink-800">一起过新年</span>
      </RouterLink>

      <!-- 账号区：登录态展示头像与昵称，未登录给登录/注册入口 -->
      <div class="flex shrink-0 items-center gap-3 text-sm text-ink-600 sm:gap-4">
        <template v-if="user.isLoggedIn">
          <RouterLink to="/user" class="flex items-center gap-2 no-underline hover:text-brand-600">
            <el-avatar :size="32" :src="user.profile.avatar || undefined" :alt="displayName">
              {{ initial }}
            </el-avatar>
            <span class="hidden max-w-24 truncate sm:inline">{{ displayName }}</span>
          </RouterLink>
          <button type="button" class="cursor-pointer hover:text-brand-600" @click="handleLogout">
            退出登录
          </button>
        </template>
        <template v-else>
          <RouterLink to="/login" class="no-underline hover:text-brand-600">登录</RouterLink>
          <RouterLink to="/register" class="no-underline hover:text-brand-600">注册</RouterLink>
        </template>
      </div>
    </div>
  </header>
</template>
