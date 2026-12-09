<script setup lang="ts">
// 顶部导航栏：品牌区 + 主导航（桌面）+ 账号区；移动端导航交给底部 TabBar
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Bell, Search } from '@element-plus/icons-vue'
import { useUserStore } from '@/stores/user'
import { useChatStore } from '@/stores/chat'
import { useNotificationStore } from '@/stores/notifications'
import type { NotificationDto } from '@/api/notifications'

const route = useRoute()
const router = useRouter()
const user = useUserStore()
const chat = useChatStore()
const notifications = useNotificationStore()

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
// 通知未读角标
const notificationBadge = computed(() =>
  notifications.unread > 99 ? '99+' : String(notifications.unread),
)

// 通知面板开关：点击通知后主动收起
const notificationVisible = ref(false)

// 通知文案：类型 + 触发者，预览内容作为第二行；合并通知补充“等 N 人”
const notificationText = (item: NotificationDto) => {
  const more = item.count > 1 ? ` 等 ${item.count} 人` : ''
  switch (item.type) {
    case 'wish_reply':
      return `${item.actorName}${more}回复了你的祝福`
    case 'wish_mention':
      return `${item.actorName}${more}在祝福里 @ 了你`
    case 'wish_reaction':
      return `${item.actorName}${more}${item.preview || '回应了你的祝福'}`
    case 'photo_like':
      return `${item.actorName}${more}赞了你的照片`
    case 'photo_comment':
      return `${item.actorName}${more}评论了你的照片`
    case 'friend_request':
      return `${item.actorName} 请求添加你为好友`
    case 'friend_accept':
      return `${item.actorName} 同意了你的好友申请`
    default:
      return item.actorName || '新通知'
  }
}

// 通知时间：今天只显示时分，其余显示月/日
const notificationTime = (iso: string) => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return sameDay
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

// 点击通知：标记已读并跳到对应内容
const openNotification = async (item: NotificationDto) => {
  notificationVisible.value = false
  if (!item.read) await notifications.markRead([item.id]).catch(() => undefined)
  if (item.targetType === 'wish') {
    router.push({ path: '/wish', query: { wish: String(item.targetId) } })
    return
  }
  if (item.targetType === 'photo') {
    // 深链到具体照片：相册页据此打开灯箱并定位
    router.push({ path: '/album', query: { photo: String(item.targetId) } })
    return
  }
  if (item.targetType === 'friend_request') {
    router.push({ path: '/chat', query: { requests: '1' } })
    return
  }
  if (item.targetType === 'friend') {
    router.push({ path: '/chat', query: { friend: String(item.targetId) } })
  }
}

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
      <RouterLink
        to="/"
        class="flex shrink-0 items-center gap-2.5 no-underline"
        aria-label="返回首页"
      >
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
            class="absolute inset-x-3 h-0.5 rounded-full bg-ink-900"
          ></span>
        </RouterLink>
      </nav>

      <span class="min-w-0 flex-1"></span>

      <!-- 账号区：登录态展示头像与昵称，未登录给登录/注册入口 -->
      <div class="flex shrink-0 items-center gap-3 text-sm text-ink-600 sm:gap-4">
        <!-- 全局搜索：游客与登录用户都可用 -->
        <RouterLink
          to="/search"
          class="flex items-center rounded-full p-1.5 text-ink-500 no-underline transition hover:bg-canvas hover:text-ink-900"
          aria-label="搜索"
        >
          <el-icon :size="18"><Search /></el-icon>
        </RouterLink>

        <template v-if="user.isLoggedIn">
          <!-- 站内通知：未读角标 + 下拉列表 -->
          <el-popover
            v-model:visible="notificationVisible"
            placement="bottom-end"
            :width="320"
            trigger="click"
            popper-class="notification-popover"
          >
            <template #reference>
              <button
                type="button"
                class="relative flex cursor-pointer items-center rounded-full p-1.5 text-ink-500 transition hover:bg-canvas hover:text-ink-900"
                aria-label="通知"
              >
                <el-icon :size="18"><Bell /></el-icon>
                <span
                  v-if="notifications.unread"
                  class="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 text-white"
                >
                  {{ notificationBadge }}
                </span>
              </button>
            </template>

            <div>
              <div class="flex items-center justify-between border-b border-line px-3 py-2">
                <span class="text-sm font-medium text-ink-900">通知</span>
                <button
                  type="button"
                  class="cursor-pointer text-xs text-ink-500 transition hover:text-accent-strong disabled:cursor-default disabled:opacity-40"
                  :disabled="!notifications.unread"
                  @click="notifications.markRead()"
                >
                  全部已读
                </button>
              </div>
              <div v-if="notifications.items.length" class="max-h-80 overflow-y-auto">
                <button
                  v-for="item in notifications.items"
                  :key="item.id"
                  type="button"
                  class="flex w-full cursor-pointer items-start gap-2 border-b border-line/60 px-3 py-2.5 text-left transition last:border-b-0 hover:bg-canvas"
                  @click="openNotification(item)"
                >
                  <span
                    class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                    :class="item.read ? 'bg-transparent' : 'bg-accent'"
                  ></span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-xs leading-5 text-ink-900">
                      {{ notificationText(item) }}
                    </span>
                    <span v-if="item.preview" class="mt-0.5 block truncate text-xs text-ink-400">
                      {{ item.preview }}
                    </span>
                    <span class="mt-0.5 block text-[11px] text-ink-300">
                      {{ notificationTime(item.createdAt) }}
                    </span>
                  </span>
                </button>
                <button
                  v-if="notifications.items.length >= 20"
                  type="button"
                  class="w-full cursor-pointer border-t border-line px-3 py-2 text-center text-xs text-ink-500 transition hover:bg-canvas hover:text-accent-strong"
                  @click="notifications.loadMore()"
                >
                  加载更多
                </button>
              </div>
              <p v-else class="px-3 py-8 text-center text-xs text-ink-400">
                {{ notifications.loading ? '加载中…' : '还没有新通知' }}
              </p>
            </div>
          </el-popover>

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
