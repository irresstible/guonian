<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// 春节（农历正月初一）对应的公历日期
// 农历没有简单的公式可推算，实务中通常查表；这里覆盖 2024-2050 年
const SPRING_FESTIVALS = [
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

// 取下一个还没到的春节：按顺序找到第一个晚于当前时间的日期
const getNextFestival = () => {
  const now = Date.now()
  const next = SPRING_FESTIVALS.map((date) => new Date(`${date}T00:00:00`)).find(
    (date) => date.getTime() > now,
  )
  // 超出表格范围时退回下一个元旦，保证组件仍有正常的倒计时
  return next ?? new Date(new Date().getFullYear() + 1, 0, 1)
}

const target = getNextFestival()
const targetYear = target.getFullYear()
// 卡片上展示具体日期，例如「2027 年 2 月 6 日 · 农历正月初一」
const targetLabel = `${targetYear} 年 ${target.getMonth() + 1} 月 ${target.getDate()} 日 · 农历正月初一`

// 剩余时间拆成天/时/分/秒，拆开存便于模板直接渲染
const days = ref(0)
const hours = ref(0)
const minutes = ref(0)
const seconds = ref(0)

// 小于 10 补零，时/分/秒固定两位
const pad = (value: number) => String(value).padStart(2, '0')

// 按当前时间重新计算剩余时长
const update = () => {
  // 用 Math.max 兜底，到点后不会出现负数
  const diff = Math.max(0, target.getTime() - Date.now())

  days.value = Math.floor(diff / 86_400_000)
  hours.value = Math.floor(diff / 3_600_000) % 24
  minutes.value = Math.floor(diff / 60_000) % 60
  seconds.value = Math.floor(diff / 1_000) % 60
}

// 定时器句柄：组件卸载时要清掉，避免内存泄漏
let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  // 先算一次，避免首帧显示 0
  update()
  timer = setInterval(update, 1000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <!-- 倒计时模块：独立区块，浅色底上的白卡数字块 -->
  <section class="mx-auto w-full max-w-3xl px-4">
    <div class="text-center">
      <h2 class="text-2xl font-bold text-ink-900">距离 {{ targetYear }} 年春节还有</h2>
      <p class="mt-2 text-sm text-ink-500">{{ targetLabel }}</p>

      <!-- 四个时间块：白卡 + 暖金描边，数字用品牌红突出 -->
      <div class="mt-6 flex items-stretch justify-center gap-2 sm:gap-4">
        <div
          class="flex flex-1 flex-col items-center rounded-2xl border border-gold-100 bg-white py-4 shadow-sm sm:max-w-24"
        >
          <span class="text-3xl font-bold tabular-nums text-brand-600 sm:text-4xl">{{ days }}</span>
          <span class="mt-1 text-xs text-ink-400">天</span>
        </div>
        <div
          class="flex flex-1 flex-col items-center rounded-2xl border border-gold-100 bg-white py-4 shadow-sm sm:max-w-24"
        >
          <span class="text-3xl font-bold tabular-nums text-brand-600 sm:text-4xl">{{
            pad(hours)
          }}</span>
          <span class="mt-1 text-xs text-ink-400">时</span>
        </div>
        <div
          class="flex flex-1 flex-col items-center rounded-2xl border border-gold-100 bg-white py-4 shadow-sm sm:max-w-24"
        >
          <span class="text-3xl font-bold tabular-nums text-brand-600 sm:text-4xl">{{
            pad(minutes)
          }}</span>
          <span class="mt-1 text-xs text-ink-400">分</span>
        </div>
        <div
          class="flex flex-1 flex-col items-center rounded-2xl border border-gold-100 bg-white py-4 shadow-sm sm:max-w-24"
        >
          <span class="text-3xl font-bold tabular-nums text-brand-600 sm:text-4xl">{{
            pad(seconds)
          }}</span>
          <span class="mt-1 text-xs text-ink-400">秒</span>
        </div>
      </div>
    </div>
  </section>
</template>
