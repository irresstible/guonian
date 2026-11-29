<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const DAY = 86_400_000

// 小年（腊月廿三）与春节（正月初一）成对出现
// 农历无法用简单公式推算，这里沿用查表方式，覆盖 2024-2050 年
const FESTIVAL_PAIRS = [
  { little: '2024-02-02', spring: '2024-02-10' },
  { little: '2025-01-22', spring: '2025-01-29' },
  { little: '2026-02-10', spring: '2026-02-17' },
  { little: '2027-01-30', spring: '2027-02-06' },
  { little: '2028-01-19', spring: '2028-01-26' },
  { little: '2029-02-06', spring: '2029-02-13' },
  { little: '2030-01-26', spring: '2030-02-03' },
  { little: '2031-01-16', spring: '2031-01-23' },
  { little: '2032-02-04', spring: '2032-02-11' },
  { little: '2033-01-23', spring: '2033-01-31' },
  { little: '2034-02-11', spring: '2034-02-19' },
  { little: '2035-01-31', spring: '2035-02-08' },
  { little: '2036-01-20', spring: '2036-01-28' },
  { little: '2037-02-07', spring: '2037-02-15' },
  { little: '2038-01-27', spring: '2038-02-04' },
  { little: '2039-01-17', spring: '2039-01-24' },
  { little: '2040-02-05', spring: '2040-02-12' },
  { little: '2041-01-25', spring: '2041-02-01' },
  { little: '2042-01-14', spring: '2042-01-22' },
  { little: '2043-02-02', spring: '2043-02-10' },
  { little: '2044-01-22', spring: '2044-01-30' },
  { little: '2045-02-09', spring: '2045-02-17' },
  { little: '2046-01-29', spring: '2046-02-06' },
  { little: '2047-01-18', spring: '2047-01-26' },
  { little: '2048-02-06', spring: '2048-02-14' },
  { little: '2049-01-26', spring: '2049-02-02' },
  { little: '2050-01-16', spring: '2050-01-23' },
]

// 表格范围之外的兜底，保证类型与渲染都稳定
const FALLBACK_PAIR = { little: '2050-01-16', spring: '2050-01-23' }

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const toTime = (date: string) => new Date(`${date}T00:00:00`).getTime()

// 中文日期，例如「2027 年 1 月 30 日 周六」
const formatDate = (date: string) => {
  const value = new Date(`${date}T00:00:00`)
  return `${value.getFullYear()} 年 ${value.getMonth() + 1} 月 ${value.getDate()} 日 ${WEEKDAYS[value.getDay()]}`
}

// 时间轴上的短日期，例如「1月30日」
const formatShort = (date: string) => {
  const value = new Date(`${date}T00:00:00`)
  return `${value.getMonth() + 1}月${value.getDate()}日`
}

// 当前时间每秒刷新，倒计时与节日切换都基于它计算
const now = ref(Date.now())

// 取正在经历的下一个春节周期：春节当天仍算本期，次日自动切到下一周期
const activePair = computed(() => {
  const current = now.value
  return FESTIVAL_PAIRS.find((pair) => toTime(pair.spring) + DAY > current) ?? FALLBACK_PAIR
})

const littleAt = computed(() => toTime(activePair.value.little))
const springAt = computed(() => toTime(activePair.value.spring))

const littlePhase = computed<'upcoming' | 'today' | 'passed'>(() => {
  if (now.value >= littleAt.value + DAY) return 'passed'
  if (now.value >= littleAt.value) return 'today'
  return 'upcoming'
})

const springPhase = computed<'upcoming' | 'today'>(() =>
  now.value >= springAt.value ? 'today' : 'upcoming',
)

interface Countdown {
  days: number
  hours: number
  minutes: number
  seconds: number
}

const pad = (value: number) => String(value).padStart(2, '0')

const splitCountdown = (target: number): Countdown => {
  const diff = Math.max(0, target - now.value)
  return {
    days: Math.floor(diff / DAY),
    hours: Math.floor(diff / 3_600_000) % 24,
    minutes: Math.floor(diff / 60_000) % 60,
    seconds: Math.floor(diff / 1_000) % 60,
  }
}

const toUnits = (value: Countdown) => [
  { label: '天', value: String(value.days) },
  { label: '时', value: pad(value.hours) },
  { label: '分', value: pad(value.minutes) },
  { label: '秒', value: pad(value.seconds) },
]

const littleCountdown = computed(() => splitCountdown(littleAt.value))
const springCountdown = computed(() => splitCountdown(springAt.value))
const littleUnits = computed(() => toUnits(littleCountdown.value))
const springUnits = computed(() => toUnits(springCountdown.value))

const pairYear = computed(() => new Date(`${activePair.value.spring}T00:00:00`).getFullYear())
const littleDate = computed(() => formatDate(activePair.value.little))
const springDate = computed(() => formatDate(activePair.value.spring))
const littleShort = computed(() => formatShort(activePair.value.little))
const springShort = computed(() => formatShort(activePair.value.spring))

// 小年还没过时，小年是「下一个」；过了则由春节接棒
const littleIsNext = computed(() => littlePhase.value !== 'passed')

const littleBadge = computed(() => {
  if (littlePhase.value === 'passed') return '已过'
  if (littlePhase.value === 'today') return '今天'
  return '下一个'
})

const springBadge = computed(() => {
  if (springPhase.value === 'today') return '今天'
  return littleIsNext.value ? '随后' : '下一个'
})

const littleCaption = computed(() => {
  if (littlePhase.value === 'passed') return '小年已过'
  if (littlePhase.value === 'today') return '今天就是小年'
  return '距离小年还有'
})

const springCaption = computed(() =>
  springPhase.value === 'today' ? '今天就是春节' : '距离春节还有',
)

// 金色粒子：固定分布，避免每次渲染跳动
const sparks = Array.from({ length: 18 }, (_, index) => ({
  left: `${((index * 41) % 94) + 3}%`,
  delay: `${(index % 9) * 0.8}s`,
  duration: `${7 + (index % 5)}s`,
  size: `${3 + (index % 3)}px`,
}))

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
  <section class="mx-auto w-full max-w-5xl px-4">
    <div
      class="countdown-shell relative overflow-hidden rounded-4xl border border-gold-200/80 px-5 py-9 shadow-[0_30px_80px_-45px_rgba(190,18,60,0.55)] sm:px-10 sm:py-11"
    >
      <!-- 装饰层：光晕、金色粒子、灯笼与「春」字水印 -->
      <div class="pointer-events-none absolute inset-0" aria-hidden="true">
        <div
          class="absolute -top-28 left-1/2 h-64 w-xl -translate-x-1/2 rounded-full bg-rose-200/45 blur-3xl"
        ></div>
        <div
          class="absolute -right-16 bottom-0 h-56 w-56 rounded-full bg-amber-200/45 blur-3xl"
        ></div>
        <span
          class="absolute -right-6 top-1/2 -translate-y-1/2 select-none font-serif text-[11rem] leading-none text-brand-600/5"
        >
          春
        </span>

        <span
          v-for="(spark, index) in sparks"
          :key="index"
          class="spark"
          :style="{
            left: spark.left,
            width: spark.size,
            height: spark.size,
            animationDelay: spark.delay,
            animationDuration: spark.duration,
          }"
        ></span>

        <div class="lantern lantern-left">
          <span class="lantern-line"></span>
          <span class="lantern-body"></span>
          <span class="lantern-tassel"></span>
        </div>
        <div class="lantern lantern-right">
          <span class="lantern-line"></span>
          <span class="lantern-body"></span>
          <span class="lantern-tassel"></span>
        </div>
      </div>

      <div class="relative">
        <header class="text-center">
          <p class="text-[11px] tracking-[0.35em] text-brand-500/80">FESTIVE COUNTDOWN</p>
          <h2 class="mt-3 text-2xl font-bold sm:text-3xl">
            <span
              class="bg-linear-to-r from-brand-600 via-rose-500 to-gold-500 bg-clip-text text-transparent"
            >
              小年 · 春节 双节倒计时
            </span>
          </h2>
          <p class="mt-2 text-sm text-ink-500">
            <template v-if="littlePhase === 'passed'">
              {{ pairYear }} 年 · 小年已过，静候新春
            </template>
            <template v-else-if="littlePhase === 'today'">
              {{ pairYear }} 年 · 今天是小年，年味渐浓
            </template>
            <template v-else> {{ pairYear }} 年 · 从腊月廿三到正月初一 </template>
          </p>
        </header>

        <!-- 节日时间轴 -->
        <div class="mx-auto mt-6 flex max-w-xl items-center gap-3 text-xs text-ink-400">
          <span class="h-px flex-1 bg-linear-to-r from-transparent to-gold-300"></span>
          <span class="shrink-0">小年 {{ littleShort }}</span>
          <span class="text-gold-500">→</span>
          <span class="shrink-0">春节 {{ springShort }}</span>
          <span class="h-px flex-1 bg-linear-to-l from-transparent to-gold-300"></span>
        </div>

        <div class="mt-7 grid gap-4 md:grid-cols-2">
          <!-- 小年 -->
          <article
            class="festival-card"
            :class="littleIsNext ? 'festival-card-active' : 'festival-card-muted'"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="flex min-w-0 items-center gap-3">
                <div class="medallion">
                  <span class="text-[9px] tracking-widest text-brand-500/80">腊月</span>
                  <span class="text-sm font-bold text-brand-600">廿三</span>
                </div>
                <div class="min-w-0">
                  <p class="text-base font-semibold text-ink-900">小年</p>
                  <p class="mt-0.5 text-xs text-ink-400">{{ littleDate }}</p>
                </div>
              </div>
              <span
                class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                :class="
                  littleBadge === '已过'
                    ? 'bg-line text-ink-400'
                    : littleBadge === '下一个'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-gold-100 text-gold-700'
                "
              >
                {{ littleBadge }}
              </span>
            </div>

            <p class="mt-4 text-xs text-ink-400">{{ littleCaption }}</p>

            <div
              v-if="littlePhase === 'passed'"
              class="mt-3 flex min-h-22 flex-col items-center justify-center rounded-2xl bg-white/55 ring-1 ring-gold-100"
            >
              <p class="text-xl font-semibold text-ink-500">小年已过</p>
              <p class="mt-1 text-xs text-ink-400">年味不减，团圆将至</p>
            </div>
            <div
              v-else-if="littlePhase === 'today'"
              class="mt-3 flex min-h-22 flex-col items-center justify-center rounded-2xl bg-white/60 ring-1 ring-brand-100"
            >
              <p class="text-2xl font-bold text-brand-600">小年快乐</p>
              <p class="mt-1 text-xs text-ink-400">腊月廿三，开始忙年</p>
            </div>
            <div v-else class="mt-3 grid grid-cols-4 gap-2">
              <div
                v-for="unit in littleUnits"
                :key="unit.label === '秒' ? 'sec-' + unit.value : unit.label"
                class="time-cell"
                :class="{ 'time-cell-beat': unit.label === '秒' }"
              >
                <span class="time-value" :class="{ 'digit-flip': unit.label === '秒' }">
                  {{ unit.value }}
                </span>
                <span class="mt-1 text-[10px] text-ink-400">{{ unit.label }}</span>
              </div>
            </div>
          </article>

          <!-- 春节 -->
          <article
            class="festival-card"
            :class="littleIsNext ? 'festival-card-muted' : 'festival-card-active'"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="flex min-w-0 items-center gap-3">
                <div class="medallion medallion-spring">
                  <span class="text-[9px] tracking-widest text-brand-500/80">正月</span>
                  <span class="text-sm font-bold text-brand-600">初一</span>
                </div>
                <div class="min-w-0">
                  <p class="text-base font-semibold text-ink-900">春节</p>
                  <p class="mt-0.5 text-xs text-ink-400">{{ springDate }}</p>
                </div>
              </div>
              <span
                class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                :class="
                  springBadge === '下一个'
                    ? 'bg-brand-600 text-white shadow-sm'
                    : springBadge === '今天'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-gold-100 text-gold-700'
                "
              >
                {{ springBadge }}
              </span>
            </div>

            <p class="mt-4 text-xs text-ink-400">{{ springCaption }}</p>

            <div
              v-if="springPhase === 'today'"
              class="mt-3 flex min-h-22 flex-col items-center justify-center rounded-2xl bg-white/60 ring-1 ring-brand-100"
            >
              <p class="text-2xl font-bold text-brand-600">新春快乐</p>
              <p class="mt-1 text-xs text-ink-400">正月初一，万事顺意</p>
            </div>
            <div v-else class="mt-3 grid grid-cols-4 gap-2">
              <div
                v-for="unit in springUnits"
                :key="unit.label === '秒' ? 'sec-' + unit.value : unit.label"
                class="time-cell"
                :class="{ 'time-cell-beat': unit.label === '秒' }"
              >
                <span class="time-value" :class="{ 'digit-flip': unit.label === '秒' }">
                  {{ unit.value }}
                </span>
                <span class="mt-1 text-[10px] text-ink-400">{{ unit.label }}</span>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.countdown-shell {
  background:
    radial-gradient(1200px 420px at 50% -12%, rgba(254, 226, 226, 0.95), transparent 70%),
    radial-gradient(520px 280px at 100% 8%, rgba(253, 230, 138, 0.5), transparent 72%),
    radial-gradient(460px 260px at 0% 100%, rgba(254, 205, 211, 0.55), transparent 72%),
    linear-gradient(
      135deg,
      rgba(255, 255, 255, 0.97),
      rgba(255, 241, 242, 0.92) 48%,
      rgba(255, 251, 235, 0.96)
    );
}

.festival-card {
  position: relative;
  overflow: hidden;
  border-radius: 1.5rem;
  border: 1px solid rgba(253, 230, 138, 0.8);
  padding: 1.15rem;
  background: linear-gradient(155deg, rgba(255, 255, 255, 0.94), rgba(255, 251, 235, 0.78));
  box-shadow:
    0 18px 40px -32px rgba(120, 53, 15, 0.5),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  transition:
    transform 0.3s ease,
    box-shadow 0.3s ease,
    border-color 0.3s ease;
}

.festival-card::before {
  content: '';
  position: absolute;
  inset: 0 auto auto 0;
  width: 100%;
  height: 2px;
  background: linear-gradient(90deg, transparent, rgba(251, 191, 36, 0.7), transparent);
  opacity: 0.55;
}

.festival-card:hover {
  transform: translateY(-3px);
  box-shadow:
    0 24px 50px -30px rgba(120, 53, 15, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
}

.festival-card-active {
  border-color: rgba(244, 63, 94, 0.32);
  animation: card-glow 4.5s ease-in-out infinite;
}

.festival-card-muted {
  opacity: 0.88;
}

.medallion {
  display: flex;
  height: 3rem;
  width: 3rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  border: 1px solid rgba(253, 230, 138, 0.9);
  background: radial-gradient(circle at 32% 28%, #fff7ed, #ffedd5 62%, #fde68a);
  box-shadow:
    0 8px 18px -12px rgba(180, 83, 9, 0.6),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
}

.medallion-spring {
  background: radial-gradient(circle at 32% 28%, #fff1f2, #ffe4e6 58%, #fecdd3);
}

.time-cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  border-radius: 0.9rem;
  border: 1px solid rgba(253, 230, 138, 0.65);
  background: rgba(255, 255, 255, 0.82);
  padding: 0.55rem 0.15rem;
  perspective: 420px;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 10px 22px -20px rgba(120, 53, 15, 0.55);
}

/* 秒数每秒翻牌：数字 3D 翻转 + 格子金色脉冲 + 向外扩散的光圈 */
.time-cell-beat {
  animation: cell-beat 0.7s cubic-bezier(0.22, 0.75, 0.3, 1);
}

.time-cell-beat::after {
  content: '';
  position: absolute;
  inset: -2px;
  border-radius: 1rem;
  border: 1px solid rgba(251, 191, 36, 0.85);
  animation: ring-out 0.7s ease-out both;
  pointer-events: none;
}

.time-value {
  font-size: 1.55rem;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: #be123c;
  text-shadow: 0 6px 18px rgba(190, 18, 60, 0.16);
  backface-visibility: hidden;
}

.digit-flip {
  display: inline-block;
  transform-origin: 50% 60%;
  animation: digit-flip 0.55s cubic-bezier(0.2, 0.75, 0.3, 1);
}

.spark {
  position: absolute;
  bottom: -12px;
  border-radius: 9999px;
  background: radial-gradient(circle, #fbbf24 0%, rgba(251, 191, 36, 0) 70%);
  animation-name: float-up;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  opacity: 0;
}

.lantern {
  position: absolute;
  top: -8px;
  display: flex;
  width: 38px;
  flex-direction: column;
  align-items: center;
  opacity: 0.9;
  transform-origin: top center;
  animation: sway 6.5s ease-in-out infinite;
}

.lantern-left {
  left: 6%;
}

.lantern-right {
  right: 7%;
  animation-delay: -2.8s;
}

.lantern-line {
  height: 26px;
  width: 1px;
  background: linear-gradient(to bottom, rgba(217, 119, 6, 0), #d97706);
}

.lantern-body {
  position: relative;
  height: 42px;
  width: 34px;
  border-radius: 9999px;
  background:
    repeating-linear-gradient(90deg, rgba(127, 29, 29, 0.16) 0 1px, transparent 1px 7px),
    radial-gradient(circle at 35% 28%, #f87171, #dc2626 55%, #991b1b);
  box-shadow:
    0 0 26px rgba(248, 113, 113, 0.42),
    inset 0 0 10px rgba(255, 255, 255, 0.22);
}

.lantern-tassel {
  height: 18px;
  width: 2px;
  background: linear-gradient(#fbbf24, #f59e0b);
}

@keyframes card-glow {
  0%,
  100% {
    box-shadow:
      0 18px 42px -32px rgba(190, 18, 60, 0.45),
      inset 0 1px 0 rgba(255, 255, 255, 0.9);
  }
  50% {
    box-shadow:
      0 24px 54px -28px rgba(190, 18, 60, 0.65),
      inset 0 1px 0 rgba(255, 255, 255, 0.9);
  }
}

@keyframes cell-beat {
  0% {
    transform: scale(1);
  }
  32% {
    transform: translateY(-3px) scale(1.06);
    border-color: rgba(251, 191, 36, 0.95);
    background: rgba(255, 251, 235, 0.98);
    box-shadow:
      0 0 0 4px rgba(251, 191, 36, 0.14),
      0 0 24px rgba(251, 191, 36, 0.45),
      inset 0 1px 0 rgba(255, 255, 255, 0.95);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes digit-flip {
  0% {
    transform: rotateX(-95deg) translateY(-2px);
    opacity: 0.1;
    filter: blur(1px);
    color: #f59e0b;
  }
  60% {
    transform: rotateX(12deg);
    opacity: 1;
    filter: blur(0);
    color: #f59e0b;
  }
  100% {
    transform: rotateX(0);
    color: #be123c;
  }
}

@keyframes ring-out {
  0% {
    transform: scale(0.92);
    opacity: 0.9;
  }
  100% {
    transform: scale(1.22);
    opacity: 0;
  }
}

@keyframes float-up {
  0% {
    transform: translateY(0) scale(0.6);
    opacity: 0;
  }
  15% {
    opacity: 0.75;
  }
  100% {
    transform: translateY(-280px) scale(1.15);
    opacity: 0;
  }
}

@keyframes sway {
  0%,
  100% {
    transform: rotate(-4deg);
  }
  50% {
    transform: rotate(4deg);
  }
}

@media (max-width: 640px) {
  .lantern {
    opacity: 0.55;
    /* 用 scale 独立缩放，避免被 sway 动画的 transform 覆盖 */
    scale: 0.8;
    transform-origin: top center;
  }
}

/* 节日页以动效为核心，不跟随系统「减少动态效果」关闭动画 */
</style>
