<script setup lang="ts">
// 右侧快捷栏：桌面端固定在右侧竖排展示，移动端收起为右下角悬浮按钮
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
// 图标直接引入组件，模板里通过 <component :is="item.icon" /> 渲染
import { ChatDotRound, Close, EditPen, Picture, Top, User } from '@element-plus/icons-vue'
// 聊天未读数：迁移到右侧栏后仍要显示角标
import { useChatStore } from '@/stores/chat'

const route = useRoute()
const chat = useChatStore()

// 四个页面入口：顺序与右侧栏从上到下一致
const pageItems = [
  { label: '祝福墙', path: '/wish', icon: EditPen },
  { label: '新年相册', path: '/album', icon: Picture },
  { label: '聊天室', path: '/chat', icon: ChatDotRound },
  { label: '用户中心', path: '/user', icon: User },
]

// 移动端菜单显隐
const mobileOpen = ref(false)
// 路由变化后自动收起移动端菜单
watch(
  () => route.path,
  () => {
    mobileOpen.value = false
  },
)

const isActive = (path: string) => route.path === path
const unreadText = computed(() => (chat.unreadCount > 99 ? '99+' : String(chat.unreadCount)))

const backToTop = () => {
  mobileOpen.value = false
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>

<template>
  <!-- 桌面端：固定在右侧垂直居中的图标栏 -->
  <nav
    class="fixed top-1/2 right-2 z-40 hidden -translate-y-1/2 flex-col rounded-2xl border border-black/5 bg-white/90 shadow-[0_12px_40px_-12px_rgba(120,53,15,0.35)] backdrop-blur xl:flex"
    aria-label="快捷入口"
  >
    <RouterLink
      v-for="item in pageItems"
      :key="item.path"
      :to="item.path"
      :aria-label="item.label"
      class="group relative flex h-12 w-12 items-center justify-center border-b border-black/5 transition last:border-b-0"
      :class="
        isActive(item.path)
          ? 'bg-brand-50/80 text-brand-600'
          : 'text-ink-500 hover:bg-brand-50/70 hover:text-brand-600'
      "
    >
      <component :is="item.icon" class="h-5 w-5" />
      <!-- 聊天未读角标 -->
      <span
        v-if="item.path === '/chat' && chat.unreadCount"
        class="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] leading-none text-white"
      >
        {{ unreadText }}
      </span>
      <!-- 悬停时在左侧显示文字，避免纯图标难以理解 -->
      <span
        class="pointer-events-none absolute right-full mr-2 whitespace-nowrap rounded-lg bg-ink-900/85 px-2.5 py-1 text-xs text-white opacity-0 transition group-hover:opacity-100"
      >
        {{ item.label }}
      </span>
    </RouterLink>

    <button
      type="button"
      class="group relative flex h-12 w-12 cursor-pointer items-center justify-center text-ink-500 transition hover:bg-brand-50/70 hover:text-brand-600"
      aria-label="返回顶部"
      @click="backToTop"
    >
      <Top class="h-5 w-5" />
      <span
        class="pointer-events-none absolute right-full mr-2 whitespace-nowrap rounded-lg bg-ink-900/85 px-2.5 py-1 text-xs text-white opacity-0 transition group-hover:opacity-100"
      >
        返回顶部
      </span>
    </button>
  </nav>

  <!-- 移动端：点击右下角按钮展开快捷菜单 -->
  <button
    v-if="mobileOpen"
    type="button"
    class="fixed inset-0 z-40 cursor-default xl:hidden"
    aria-label="关闭快捷菜单"
    @click="mobileOpen = false"
  ></button>

  <div class="fixed right-4 bottom-5 z-50 xl:hidden">
    <Transition name="dock-menu">
      <div
        v-if="mobileOpen"
        class="mb-3 flex w-44 flex-col overflow-hidden rounded-2xl border border-black/5 bg-white/95 py-1 shadow-xl backdrop-blur"
      >
        <RouterLink
          v-for="item in pageItems"
          :key="item.path"
          :to="item.path"
          class="flex items-center gap-2.5 px-3.5 py-2.5 text-sm no-underline transition"
          :class="
            isActive(item.path) ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-brand-50/60'
          "
        >
          <component :is="item.icon" class="h-4 w-4" />
          <span>{{ item.label }}</span>
          <span
            v-if="item.path === '/chat' && chat.unreadCount"
            class="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] leading-none text-white"
          >
            {{ unreadText }}
          </span>
        </RouterLink>

        <button
          type="button"
          class="flex cursor-pointer items-center gap-2.5 border-t border-black/5 px-3.5 py-2.5 text-left text-sm text-ink-600 transition hover:bg-brand-50/60 hover:text-brand-600"
          @click="backToTop"
        >
          <Top class="h-4 w-4" />
          <span>返回顶部</span>
        </button>
      </div>
    </Transition>

    <button
      type="button"
      class="ml-auto flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-brand-600 text-white shadow-lg shadow-brand-900/25 transition hover:bg-brand-700"
      :aria-expanded="mobileOpen ? 'true' : 'false'"
      aria-label="快捷入口"
      @click="mobileOpen = !mobileOpen"
    >
      <Close v-if="mobileOpen" class="h-5 w-5" />
      <EditPen v-else class="h-5 w-5" />
    </button>
  </div>
</template>

<style scoped>
/* 移动端菜单的展开/收起动画 */
.dock-menu-enter-active,
.dock-menu-leave-active {
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}

.dock-menu-enter-from,
.dock-menu-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
