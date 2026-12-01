<script setup lang="ts">
// 顶部导航栏：品牌区 + 主导航（桌面）+ 账号区；移动端导航交给底部 TabBar
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useUserStore } from '@/stores/user'
import { useChatStore } from '@/stores/chat'

const route = useRoute()
const router = useRouter()
const user = useUserStore()
const chat = useChatStore()

// 主导航四个目的地：顺序即桌面顶栏从左到右
const navItems = [
  { label: '首页', path: '/' },
  { label: '祝福墙', path: '/wish' },
  { label: '相册', path: '/album' },
  { label: '聊天室', path: '/chat' },
]

const isActive = (path: string) => route.path === path

// 优先显示昵称，未设置时退回账号
const displayName = computed(() => user.profile.nickname || user.account)
// 没有头像时用展示名首字占位
const initial = computed(() => displayName.value.slice(0, 1) || '我')
// 聊天未读角标
const unreadText = computed(() => (chat.unreadCount > 99 ? '99+' : String(chat.unreadCount)))

// 退出登录：服务端吊销会话并清除本地状态，然后回首页
const handleLogout = async () => {
  await user.logout()
  ElMessage.success('已退出登录')
  router.push('/')
}

// 头像下拉菜单指令
const onUserCommand = (command: unknown) => {
  if (command === 'centre') router.push('/user')
  else if (command === 'logout') void handleLogout()
}
</script>

<template>
  <!-- 顶栏固定 56px：surface 底 + 1px 底边线，不再随滚动变色 -->
  <header class="sticky top-0 z-50 border-b border-line bg-surface">
    <div class="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4">
      <!-- 品牌区：点击回到首页 -->
      <RouterLink to="/" class="flex shrink-0 items-center gap-2.5 no-underline" aria-label="返回首页">
        <img
          src="@/assets/img/logo.jpg"
          alt="一起过新年 logo"
          class="h-9 w-9 rounded-full object-cover"
        />
        <span class="text-base font-semibold text-ink-900">一起过新年</span>
      </RouterLink>

      <!-- 主导航：桌面端常驻，当前项文字加重 + 2px 下划线 -->
      <nav class="hidden items-center gap-1 md:flex" aria-label="主导航">
        <RouterLink
          v-for="item in navItems"
          :key="item.path"
          :to="item.path"
          class="relative rounded-md px-3 py-1.5 text-sm no-underline transition"
          :class="
            isActive(item.path)
              ? 'font-medium text-ink-900'
              : 'text-ink-500 hover:bg-canvas hover:text-ink-900'
          "
          :aria-current="isActive(item.path) ? 'page' : undefined"
        >
          {{ item.label }}
          <!-- 聊天未读角标 -->
          <span
            v-if="item.path === '/chat' && chat.unreadCount"
            class="absolute -top-0.5 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-none text-white"
          >
            {{ unreadText }}
          </span>
          <!-- 当前项下划线 -->
          <span
            v-if="isActive(item.path)"
            class="absolute inset-x-3 -bottom-[7px] h-0.5 rounded-full bg-ink-900"
          ></span>
        </RouterLink>
      </nav>

      <span class="min-w-0 flex-1"></span>

      <!-- 账号区：登录态展示头像与昵称，未登录给登录/注册入口 -->
      <div class="flex shrink-0 items-center gap-3 text-sm text-ink-600 sm:gap-4">
        <template v-if="user.isLoggedIn">
          <el-dropdown trigger="click" @command="onUserCommand">
            <button
              type="button"
              class="flex cursor-pointer items-center gap-2 rounded-full p-0.5 transition hover:bg-canvas"
              aria-label="账号菜单"
            >
              <el-avatar :size="32" :src="user.profile.avatar || undefined" :alt="displayName">
                {{ initial }}
              </el-avatar>
              <span class="hidden max-w-24 truncate sm:inline">{{ displayName }}</span>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="centre">用户中心</el-dropdown-item>
                <el-dropdown-item command="logout" divided>退出登录</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </template>
        <template v-else>
          <RouterLink to="/login" class="no-underline hover:text-accent-strong">登录</RouterLink>
          <RouterLink
            to="/register"
            class="rounded-lg bg-accent px-3.5 py-1.5 text-sm font-medium text-white no-underline transition hover:bg-accent-strong"
          >
            注册
          </RouterLink>
        </template>
      </div>
    </div>
  </header>
</template>
