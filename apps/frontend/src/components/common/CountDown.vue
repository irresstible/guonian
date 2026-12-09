<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
// 数字条独立成子组件：秒级跳动只重渲染数字，品牌与日期标签保持静态
import CountdownUnits from '@/components/common/CountdownUnits.vue'

const DAY = 86_400_000

// 春节（正月初一）日期查表，覆盖 2024-2050 年；农历无法用简单公式推算
const SPRING_DATES = [
  '2024-02-10',
  '2025-01-29',
  '2026-02-17',
  '2027-02-06',
  '2028-01-26',
  '2029-02-13',
  '2030-02-03',
  '2031-01-23',
  '2032-02-11',
  '2033-01-31',
  '2034-02-19',
  '2035-02-08',
  '2036-01-28',
  '2037-02-15',
  '2038-02-04',
  '2039-01-24',
  '2040-02-12',
  '2041-02-01',
  '2042-01-22',
  '2043-02-10',
  '2044-01-30',
  '2045-02-17',
  '2046-02-06',
  '2047-01-26',
  '2048-02-14',
  '2049-02-02',
  '2050-01-23',
]

// 表格范围之外的兜底，保证类型与渲染都稳定
const FALLBACK_DATE = '2050-01-23'

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const toTime = (date: string) => new Date(`${date}T00:00:00`).getTime()

// 中文日期，例如「2027 年 2 月 6 日 周六」
const formatDate = (date: string) => {
  const value = new Date(`${date}T00:00:00`)
  return `${value.getFullYear()} 年 ${value.getMonth() + 1} 月 ${value.getDate()} 日 ${WEEKDAYS[value.getDay()]}`
}

// 日期只在跨天时变化，30 秒刷新一次足够；秒级跳动由 CountdownUnits 负责
const now = ref(Date.now())

// 取正在经历的下一个春节：春节当天仍算本期，次日自动切到下一周期
const springDate = computed(
  () => SPRING_DATES.find((date) => toTime(date) + DAY > now.value) ?? FALLBACK_DATE,
)
const springAt = computed(() => toTime(springDate.value))
const pairYear = computed(() => new Date(`${springDate.value}T00:00:00`).getFullYear())

let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  now.value = Date.now()
  timer = setInterval(() => {
    now.value = Date.now()
  }, 30_000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <!-- 倒计时条：降噪后的独立信息条，数字等宽对齐 -->
  <section
    class="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-xl border border-line bg-surface px-5 py-5 sm:px-8"
    aria-label="春节倒计时"
  >
    <div>
      <p class="text-sm font-medium text-ink-700">距离 {{ pairYear }} 年春节</p>
      <p class="mt-0.5 text-xs text-ink-400">{{ formatDate(springDate) }}</p>
    </div>
    <CountdownUnits :spring-at="springAt" />
  </section>
</template>
