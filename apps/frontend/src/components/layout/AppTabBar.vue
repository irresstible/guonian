<script setup lang="ts">
// 移动端底部 TabBar：五个主目的地一字排开，替代悬浮球菜单，仅 md 以下显示。
// 顺序固定为首页/祝福墙/相册/聊天/我的，与视觉顺序一致。
// 数据来源是路由与 chat store，仅负责展示、高亮与未读角标。
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { ChatDotRound, EditPen, HomeFilled, Picture, User } from '@element-plus/icons-vue'
import { useChatStore } from '@/stores/chat'
// 聊天会话展开时隐藏，让输入区贴住屏幕底部
import { chatConversationOpen } from '@/composables/useChatUi'

const route = useRoute()
const chat = useChatStore()

// 「我的」未登录时由全局守卫带去登录页
const tabItems = [
  { label: '首页', path: '/', icon: HomeFilled },
  { label: '祝福墙', path: '/wish', icon: EditPen },
  { label: '相册', path: '/album', icon: Picture },
  { label: '聊天', path: '/chat', icon: ChatDotRound },
  { label: '我的', path: '/user', icon: User },
]

// 精确匹配路径决定高亮，避免子路由误亮到其他项
const isActive = (path: string) => route.path === path
// 未读数超过 99 时显示 99+，避免角标被撑宽
const unreadText = computed(() => (chat.unreadCount > 99 ? '99+' : String(chat.unreadCount)))
// 会话展开中：整条 TabBar 让位给聊天输入区
const visible = computed(() => !(route.name === 'chat' && chatConversationOpen.value))
</script>

<template>
  <nav
    v-show="visible"
    class="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-surface/95 backdrop-blur md:hidden"
    :style="{ paddingBottom: 'env(safe-area-inset-bottom)' }"
    aria-label="主导航"
  >
    <div class="flex">
      <RouterLink
        v-for="item in tabItems"
        :key="item.path"
        :to="item.path"
        class="relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 no-underline transition"
        :class="isActive(item.path) ? 'text-accent-strong' : 'text-ink-500 hover:text-ink-700'"
        :aria-current="isActive(item.path) ? 'page' : undefined"
      >
        <el-icon :size="20"><component :is="item.icon" /></el-icon>
        <span class="text-[11px]" :class="isActive(item.path) ? 'font-medium' : ''">
          {{ item.label }}
        </span>
        <!-- 聊天未读角标 -->
        <span
          v-if="item.path === '/chat' && chat.unreadCount"
          class="absolute top-1.5 right-[calc(50%-1.4rem)] flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-none text-white"
        >
          {{ unreadText }}
        </span>
      </RouterLink>
    </div>
  </nav>
</template>
