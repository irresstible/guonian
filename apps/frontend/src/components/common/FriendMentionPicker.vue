<script setup lang="ts">
// @ 好友选择器：弹出当前用户好友列表，选中后向父级发出提及文本。
// 好友数据来自 chat store，弹层每次打开时兜底加载，已加载则直接复用。
// 游客或暂无好友时只渲染提示文案，不展示列表。
import { ref } from 'vue'
import { useChatStore } from '@/stores/chat'
import { useUserStore } from '@/stores/user'

// 小尺寸用于回复框等紧凑场景
const props = defineProps<{ small?: boolean }>()

const emit = defineEmits<{ select: [mention: string] }>()

const chat = useChatStore()
const user = useUserStore()
const visible = ref(false)

// 打开时确保好友列表已加载，已加载则直接复用
const onShow = () => {
  chat.load().catch(() => undefined)
}

// 统一输出「@昵称 + 空格」，父级可直接插入输入框光标处
const pick = (name: string) => {
  emit('select', `@${name} `)
  visible.value = false
}
</script>

<template>
  <el-popover
    v-model:visible="visible"
    placement="top-end"
    :width="220"
    trigger="click"
    @show="onShow"
  >
    <template #reference>
      <button
        type="button"
        class="flex shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-500 leading-none transition hover:bg-canvas hover:text-ink-700"
        :class="props.small ? 'h-6 w-6 text-sm' : 'h-8 w-8 text-sm'"
        title="@ 好友"
        aria-label="@ 好友"
      >
        @
      </button>
    </template>

    <p v-if="!user.isLoggedIn" class="px-2 py-3 text-center text-xs text-ink-400">
      登录后可 @ 好友
    </p>
    <p v-else-if="!chat.friends.length" class="px-2 py-3 text-center text-xs text-ink-400">
      还没有好友，可在聊天室添加
    </p>
    <ul v-else class="max-h-56 overflow-y-auto">
      <li v-for="friend in chat.friends" :key="friend.id">
        <button
          type="button"
          class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-ink-700 transition hover:bg-canvas"
          @click="pick(friend.name)"
        >
          <el-avatar :size="22">{{ friend.name.slice(0, 1) }}</el-avatar>
          <span class="truncate">{{ friend.name }}</span>
        </button>
      </li>
    </ul>
  </el-popover>
</template>
