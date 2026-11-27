<script setup lang="ts">
// onBeforeUnmount / onMounted：注册和移除滚动监听
// computed：计算右侧显示的昵称
// ref：记录是否已下滑超过阈值
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
// useRoute：读取当前路径，用于菜单高亮同步；useRouter：退出登录后回首页
import { useRoute, useRouter } from 'vue-router'
// ElMessage：退出登录提示
import { ElMessage } from 'element-plus'
// 登录态与个人资料
import { useUserStore } from '@/stores/user'
// 聊天未读数：显示在「聊天室」菜单旁
import { useChatStore } from '@/stores/chat'

const route = useRoute()
const router = useRouter()
const user = useUserStore()
const chat = useChatStore()

// 移动端抽屉菜单显隐
const menuVisible = ref(false)

// 导航项：桌面菜单和移动端抽屉共用
const navItems = [
  { label: '祝福许愿墙', path: '/wish' },
  { label: '聊天室', path: '/chat' },
  { label: '新年相册', path: '/album' },
  { label: '用户中心', path: '/user' },
]

// 菜单点击：需要登录的页面由路由守卫统一跳转登录页
const handleSelect = (path: string) => {
  if (path === route.path) return
  router.push(path)
}

// 优先显示昵称，未设置时退回账号
const displayName = computed(() => user.profile.nickname || user.account)
// 没有头像时用展示名首字占位
const initial = computed(() => displayName.value.slice(0, 1) || '我')

// 移动端点击导航：先收起抽屉，再走统一的登录判断
const goTo = (path: string) => {
  menuVisible.value = false
  handleSelect(path)
}

// 退出登录：服务端吊销会话并清除本地状态，然后回首页
const handleLogout = async () => {
  menuVisible.value = false
  await user.logout()
  ElMessage.success('已退出登录')
  router.push('/')
}

// 下滑超过这个距离后，导航栏吸顶并加背景和阴影
const THRESHOLD = 60
const scrolled = ref(false)

// 滚动事件里只做一次阈值比较，开销很小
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
  <!-- 导航栏：sticky 让它在滚动时固定在视口顶部；
       下滑超过阈值后补上白底、模糊和阴影，避免遮住内容看不清 -->
  <header
    class="sticky top-0 z-50 px-4 transition-colors duration-300"
    :class="scrolled ? 'bg-white/65 shadow-md backdrop-blur' : 'bg-transparent'"
  >
    <!-- 版心：与页面内容统一为 max-w-6xl -->
    <div class="mx-auto flex h-16 w-full max-w-6xl items-center gap-12.5">
      <!-- 点击 logo 回到首页 -->
      <RouterLink to="/" class="shrink-0" aria-label="返回首页">
        <img
          src="@/assets/img/logo.jpg"
          alt="一起过新年 logo"
          class="h-10 w-10 rounded-full object-cover"
        />
      </RouterLink>

      <!-- 桌面端菜单：default-active 绑定当前路径，刷新或直接访问时高亮正确；
           点击由 handleSelect 接管，需要登录的页面先弹登录框 -->
      <el-menu
        mode="horizontal"
        :default-active="route.path"
        :ellipsis="false"
        class="hidden h-16 flex-1 gap-7.5 border-b-0! whitespace-nowrap [--el-menu-active-color:var(--color-brand-600)] [--el-menu-text-color:var(--color-ink-700)] [--el-menu-bg-color:transparent] [--el-menu-base-level-padding:0px] [--el-menu-hover-bg-color:transparent] md:flex"
        @select="handleSelect"
      >
        <el-menu-item v-for="item in navItems" :key="item.path" :index="item.path">
          <span class="flex items-center gap-1.5">
            {{ item.label }}
            <span
              v-if="item.path === '/chat' && chat.unreadCount"
              class="flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] leading-none text-white"
            >
              {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
            </span>
          </span>
        </el-menu-item>
      </el-menu>

      <!-- 桌面端登录态：未登录给登录/注册入口，已登录显示昵称与退出 -->
      <div class="ml-auto hidden shrink-0 items-center gap-4 text-sm text-ink-600 md:flex">
        <template v-if="user.isLoggedIn">
          <!-- 已登录：有上传头像就显示头像，没有则回退到昵称首字 -->
          <RouterLink to="/user" class="flex items-center gap-2 no-underline hover:text-brand-600">
            <el-avatar :size="32" :src="user.profile.avatar || undefined" :alt="displayName">
              {{ initial }}
            </el-avatar>
            <span>{{ displayName }}</span>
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

      <!-- 移动端：汉堡按钮打开抽屉菜单 -->
      <button
        type="button"
        class="ml-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-ink-700 transition hover:bg-white/70 md:hidden"
        aria-label="打开导航菜单"
        @click="menuVisible = true"
      >
        <el-icon :size="22"><Menu /></el-icon>
      </button>
    </div>
  </header>

  <!-- 移动端抽屉：导航与登录状态都收在这里 -->
  <el-drawer v-model="menuVisible" direction="rtl" size="260px" :with-header="false">
    <div class="flex h-full flex-col">
      <p class="text-base font-semibold text-ink-800">导航</p>

      <nav class="mt-4 flex flex-col gap-1">
        <button
          v-for="item in navItems"
          :key="item.path"
          type="button"
          class="flex cursor-pointer items-center justify-between rounded-xl px-3 py-3 text-left text-sm transition"
          :class="
            route.path === item.path
              ? 'bg-brand-50 text-brand-700'
              : 'text-ink-600 hover:bg-brand-50/60'
          "
          @click="goTo(item.path)"
        >
          <span>{{ item.label }}</span>
          <span
            v-if="item.path === '/chat' && chat.unreadCount"
            class="flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] leading-none text-white"
          >
            {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
          </span>
        </button>
      </nav>

      <!-- 抽屉底部：沿用桌面端的登录态展示 -->
      <div class="mt-auto border-t border-line pt-4">
        <template v-if="user.isLoggedIn">
          <RouterLink
            to="/user"
            class="flex items-center gap-2 text-sm text-ink-700 no-underline"
            @click="menuVisible = false"
          >
            <el-avatar :size="32" :src="user.profile.avatar || undefined" :alt="displayName">
              {{ initial }}
            </el-avatar>
            <span class="truncate">{{ displayName }}</span>
          </RouterLink>
          <button
            type="button"
            class="mt-3 w-full cursor-pointer rounded-xl border border-line py-2 text-sm text-ink-600 transition hover:text-brand-600"
            @click="handleLogout"
          >
            退出登录
          </button>
        </template>
        <div v-else class="flex gap-3">
          <RouterLink to="/login" class="flex-1 no-underline" @click="menuVisible = false">
            <el-button class="w-full">登录</el-button>
          </RouterLink>
          <RouterLink to="/register" class="flex-1 no-underline" @click="menuVisible = false">
            <el-button type="primary" class="w-full">注册</el-button>
          </RouterLink>
        </div>
      </div>
    </div>
  </el-drawer>
</template>
