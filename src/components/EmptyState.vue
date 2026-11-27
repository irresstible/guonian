<script setup lang="ts">
// 只允许当前项目用到的几个图标，避免运行时按字符串查找失败
import { computed } from 'vue'
import { ChatDotRound, ChatLineSquare, Picture, User } from '@element-plus/icons-vue'

// 空状态卡：图标 + 文案，可选操作按钮通过默认插槽传入
const props = withDefaults(
  defineProps<{
    icon?: '' | 'User' | 'Picture' | 'ChatDotRound' | 'ChatLineSquare'
    text: string
  }>(),
  { icon: '' },
)

const iconMap = { User, Picture, ChatDotRound, ChatLineSquare }
const iconComponent = computed(() => (props.icon ? iconMap[props.icon] : null))
</script>

<template>
  <div
    class="flex flex-col items-center gap-5 rounded-3xl border border-line bg-white/90 px-6 py-16 text-center shadow-md shadow-gold-200/40"
  >
    <div
      v-if="iconComponent"
      class="flex h-16 w-16 items-center justify-center rounded-full bg-linear-to-br from-brand-500 to-gold-400 text-white shadow-lg shadow-brand-300/40"
    >
      <el-icon class="text-3xl"><component :is="iconComponent" /></el-icon>
    </div>
    <p class="text-ink-600">{{ text }}</p>
    <slot />
  </div>
</template>
