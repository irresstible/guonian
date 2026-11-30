<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

// 倒计时数字条：独立子组件每秒自转，父级（品牌与日期标签）不必跟着重渲染
const props = defineProps<{ springAt: number }>()

const DAY = 86_400_000
const pad = (value: number) => String(value).padStart(2, '0')
const now = ref(Date.now())

const units = computed(() => {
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
