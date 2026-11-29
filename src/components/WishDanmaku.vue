<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { fetchDanmaku } from '@/api/wish'

// 祝福弹幕：轮询新增祝福，逐条从右向左飘过；首次请求只取基线，避免回放历史
interface DanmakuItem {
  id: number
  text: string
  lane: number
}

const POLL_INTERVAL = 8000
const RELEASE_INTERVAL = 1400
const ITEM_LIFETIME = 10000
const LANES = 2

const active = ref<DanmakuItem[]>([])
const pending: DanmakuItem[] = []
let lastId = 0
let laneSeed = 0
let pollTimer: number | undefined
let releaseTimer: number | undefined
const itemTimers = new Set<number>()

const shorten = (text: string) => (text.length > 42 ? `${text.slice(0, 42)}…` : text)

// 逐条放行，避免同一批新祝福完全重叠
const release = () => {
  const next = pending.shift()
  if (!next) return
  next.lane = laneSeed % LANES
  laneSeed += 1
  active.value.push(next)
  const timer = window.setTimeout(() => {
    active.value = active.value.filter((item) => item.id !== next.id)
    itemTimers.delete(timer)
  }, ITEM_LIFETIME)
  itemTimers.add(timer)
}

const poll = async () => {
  try {
    const data = await fetchDanmaku(lastId)
    if (!lastId) {
      lastId = data.latestId
      return
    }
    lastId = Math.max(lastId, data.latestId)
    for (const wish of data.wishes) {
      pending.push({
        id: wish.id,
        text: shorten(`${wish.name}：${wish.content || '[动图]'}`),
        lane: 0,
      })
    }
  } catch {
    // 轮询失败静默处理，下个周期自动重试
  }
}

onMounted(async () => {
  await poll()
  pollTimer = window.setInterval(poll, POLL_INTERVAL)
  releaseTimer = window.setInterval(release, RELEASE_INTERVAL)
})

onBeforeUnmount(() => {
  if (pollTimer) window.clearInterval(pollTimer)
  if (releaseTimer) window.clearInterval(releaseTimer)
  for (const timer of itemTimers) window.clearTimeout(timer)
  itemTimers.clear()
  pending.length = 0
})
</script>

<template>
  <div
    class="relative h-14 overflow-hidden rounded-2xl bg-linear-to-r from-brand-50/90 via-white/80 to-gold-50/90 ring-1 ring-black/5"
  >
    <span
      class="pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-brand-600 shadow-sm"
    >
      实时祝福
    </span>
    <div class="absolute inset-y-0 right-0 left-20 overflow-hidden">
      <span
        v-for="item in active"
        :key="item.id"
        class="wish-danmaku-item absolute rounded-full bg-white/90 px-3 py-1 text-xs whitespace-nowrap text-ink-600 shadow-sm ring-1 ring-black/5"
        :style="{ top: `${item.lane * 24 + 6}px` }"
      >
        {{ item.text }}
      </span>
    </div>
  </div>
</template>

<style>
/* 关键帧放全局，避免 scoped 处理影响动画名，确保弹幕一定横向滚动 */
@keyframes wish-danmaku-move {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(calc(-100vw - 100%));
  }
}

.wish-danmaku-item {
  left: 100%;
  animation: wish-danmaku-move 9s linear forwards;
  will-change: transform;
}
</style>
