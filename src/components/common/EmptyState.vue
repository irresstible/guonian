<script setup lang="ts">
// 通用空状态占位：可选图标 + 必填文案，操作按钮由默认插槽传入。
// 图标名只接受下方枚举，从本地映射取组件，避免传入未注册名称导致渲染失败。
// 图标组件按需引入，避免整套图标进包
import { computed } from 'vue'
import { ChatDotRound, ChatLineSquare, Picture, User } from '@element-plus/icons-vue'

// icon 为空串表示不显示图标；text 是唯一必填项；retryable 时展示重试按钮
const props = withDefaults(
  defineProps<{
    icon?: '' | 'User' | 'Picture' | 'ChatDotRound' | 'ChatLineSquare'
    text: string
    retryable?: boolean
  }>(),
  { icon: '', retryable: false },
)

// 重试：由使用方决定重拉哪个接口
const emit = defineEmits<{ retry: [] }>()

// 图标名到组件的映射；icon 留空或未命中时不渲染图标区
const iconMap = { User, Picture, ChatDotRound, ChatLineSquare }
const iconComponent = computed(() => (props.icon ? iconMap[props.icon] : null))
</script>

<template>
  <div
    class="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-14 text-center"
  >
    <div
      v-if="iconComponent"
      class="flex h-14 w-14 items-center justify-center rounded-full border border-line bg-canvas text-ink-400"
    >
      <el-icon :size="26"><component :is="iconComponent" /></el-icon>
    </div>
    <p class="text-sm text-ink-500">{{ text }}</p>
    <el-button
      v-if="retryable"
      size="small"
      plain
      type="primary"
      class="mt-1"
      @click="emit('retry')"
    >
      重试
    </el-button>
    <slot />
  </div>
</template>
