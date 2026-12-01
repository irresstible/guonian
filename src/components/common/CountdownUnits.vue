<script setup lang="ts">
// 首页倒计时数字条：把距新年（springAt）的剩余毫秒拆成「天/时/分/秒」展示。
// 数据来源是父级传入的时间戳，内部每秒自更新；目标时间已过时统一显示 0。
// 独立成子组件，避免父级的品牌与日期标签跟着每秒重渲染。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

// springAt 为目标时间戳（毫秒），由父级传入
const props = defineProps<{ springAt: number }>()

const DAY = 86_400_000
const pad = (value: number) => String(value).padStart(2, '0')
const now = ref(Date.now())

const units = computed(() => {
  // 剩余时长为负时按 0 截断，跨年后显示全 0 而不是负数
  const diff = Math.max(0, props.springAt - now.value)
  return [
    { label: '天', value: String(Math.floor(diff / DAY)) },
    { label: '时', value: pad(Math.floor(diff / 3_600_000) % 24) },
    { label: '分', value: pad(Math.floor(diff / 60_000) % 60) },
    { label: '秒', value: pad(Math.floor(diff / 1_000) % 60) },
  ]
})

let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  now.value = Date.now()
  timer = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})

// 卸载时停止计时，避免离开首页后定时器仍在触发渲染
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div class="flex items-end gap-5 sm:gap-7">
    <div v-for="unit in units" :key="unit.label" class="text-center">
      <p class="text-2xl font-semibold text-ink-900 tabular-nums sm:text-3xl">{{ unit.value }}</p>
      <p class="mt-1 text-xs text-ink-400">{{ unit.label }}</p>
    </div>
  </div>
</template>
