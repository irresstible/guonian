<script setup lang="ts">
// 全局搜索：祝福与照片统一入口，输入防抖、结果分栏；照片点击跳相册深链
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import PageShell from '@/components/layout/PageShell.vue'
import { searchAll } from '@/api/search'
import type { SearchResult } from '@/api/search'
import { ApiRequestError } from '@/api/http'

type Tab = 'all' | 'wish' | 'photo'

const route = useRoute()
const router = useRouter()

const RECENT_KEY = 'newyears:search-recent'

const keyword = ref(typeof route.query.q === 'string' ? route.query.q : '')
const tab = ref<Tab>('all')
const loading = ref(false)
const searched = ref(false)
const error = ref('')
const result = ref<SearchResult>({ ok: true, wishes: [], photos: [] })

let debounceTimer: number | undefined
let requestId = 0

// 最近搜索：只存在本机，最多保留 8 条
const readRecent = (): string[] => {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : []
  } catch {
    return []
  }
}
const recent = ref<string[]>(readRecent())

const remember = (value: string) => {
  const next = [value, ...recent.value.filter((item) => item !== value)].slice(0, 8)
  recent.value = next
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // 隐私模式下写入失败不影响搜索
  }
}

const clearRecent = () => {
  recent.value = []
  try {
    localStorage.removeItem(RECENT_KEY)
  } catch {
    // 忽略
  }
}

const wishCount = computed(() => result.value.wishes.length)
const photoCount = computed(() => result.value.photos.length)
const total = computed(() => wishCount.value + photoCount.value)
const empty = computed(() => searched.value && !loading.value && total.value === 0)

const formatTime = (iso: string) => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const reset = () => {
  // 让仍在途中的请求失效，避免清空输入后旧结果又回填
  requestId += 1
  loading.value = false
  result.value = { ok: true, wishes: [], photos: [] }
  searched.value = false
  error.value = ''
}

// 执行搜索：只采用最后一次请求的结果，避免快速输入时旧响应覆盖新结果
const runSearch = async () => {
  window.clearTimeout(debounceTimer)
  const q = keyword.value.trim()
  if (!q) {
    reset()
    router.replace({ path: '/search' }).catch(() => undefined)
    return
  }

  const current = ++requestId
  loading.value = true
  error.value = ''
  try {
    const data = await searchAll(q)
    if (current !== requestId) return
    result.value = data
    searched.value = true
    remember(q)
    router.replace({ path: '/search', query: { q } }).catch(() => undefined)
  } catch (err) {
    if (current !== requestId) return
    searched.value = true
    error.value = err instanceof ApiRequestError ? err.message : '搜索失败，请稍后重试'
    ElMessage.error(error.value)
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch(keyword, (value) => {
  window.clearTimeout(debounceTimer)
  if (!value.trim()) {
    reset()
    router.replace({ path: '/search' }).catch(() => undefined)
    return
  }
  debounceTimer = window.setTimeout(() => void runSearch(), 320)
})

// 浏览器前进/后退时同步关键词，但避免和输入框自身触发互相覆盖
watch(
  () => route.query.q,
  (value) => {
    const next = typeof value === 'string' ? value : ''
    if (next && next !== keyword.value) keyword.value = next
  },
)

const applyRecent = (value: string) => {
  // 交给 keyword 的防抖逻辑处理，避免同一次点击发起两次请求
  keyword.value = value
}

const openWish = (id: number) => {
  router.push({ path: '/wish', query: { wish: String(id) } })
}

// 照片结果跳转相册并定位到这张照片，而不是只打开相册列表
const openPhoto = (id: number) => {
  router.push({ path: '/album', query: { photo: String(id) } })
}

onMounted(() => {
  if (keyword.value.trim()) void runSearch()
})

onUnmounted(() => {
  window.clearTimeout(debounceTimer)
})
</script>

<template>
  <PageShell title="搜索" subtitle="搜祝福、照片或昵称，找到你记得的那一段">
    <div class="mx-auto max-w-4xl">
      <!-- 搜索框：回车立即搜索，输入后自动防抖 -->
      <el-input
        v-model="keyword"
        size="large"
        clearable
        placeholder="搜索祝福、照片或昵称"
        aria-label="搜索祝福、照片或昵称"
        @keyup.enter="runSearch"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>

      <!-- 未输入：展示最近搜索，降低二次查找成本 -->
      <section v-if="!keyword.trim()" class="mt-8">
        <div v-if="recent.length" class="rounded-xl border border-line bg-surface p-4">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-medium text-ink-900">最近搜索</h2>
            <button
              type="button"
              class="cursor-pointer text-xs text-ink-400 transition hover:text-accent-strong"
              @click="clearRecent"
            >
              清空
            </button>
          </div>
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              v-for="item in recent"
              :key="item"
              type="button"
              class="cursor-pointer rounded-full border border-line bg-canvas px-3 py-1 text-xs text-ink-600 transition hover:border-accent/40 hover:text-accent-strong"
              @click="applyRecent(item)"
            >
              {{ item }}
            </button>
          </div>
        </div>
        <p v-else class="text-sm text-ink-400">
          试试搜索「新年」「平安」「照片里的名字」，或者好友的昵称。
        </p>
      </section>

      <template v-else>
        <!-- 结果分类：全部 / 祝福 / 照片 -->
        <div class="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="搜索结果分类">
          <button
            type="button"
            role="tab"
            :aria-selected="tab === 'all'"
            class="cursor-pointer rounded-full px-3 py-1.5 text-sm transition"
            :class="
              tab === 'all'
                ? 'bg-ink-900 font-medium text-white'
                : 'bg-surface text-ink-600 ring-1 ring-line hover:text-ink-900'
            "
            @click="tab = 'all'"
          >
            全部 {{ total }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="tab === 'wish'"
            class="cursor-pointer rounded-full px-3 py-1.5 text-sm transition"
            :class="
              tab === 'wish'
                ? 'bg-ink-900 font-medium text-white'
                : 'bg-surface text-ink-600 ring-1 ring-line hover:text-ink-900'
            "
            @click="tab = 'wish'"
          >
            祝福 {{ wishCount }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="tab === 'photo'"
            class="cursor-pointer rounded-full px-3 py-1.5 text-sm transition"
            :class="
              tab === 'photo'
                ? 'bg-ink-900 font-medium text-white'
                : 'bg-surface text-ink-600 ring-1 ring-line hover:text-ink-900'
            "
            @click="tab = 'photo'"
          >
            照片 {{ photoCount }}
          </button>
        </div>

        <el-skeleton v-if="loading" class="mt-6" :rows="5" animated />

        <template v-else>
          <p v-if="error" class="mt-6 text-sm text-rose-500">{{ error }}</p>
          <p v-else-if="empty" class="mt-8 text-sm text-ink-400">
            没有找到与「{{ keyword.trim() }}」相关的内容，换个关键词试试。
          </p>

          <section
            v-if="(tab === 'all' || tab === 'wish') && wishCount"
            class="mt-8"
            aria-labelledby="search-wish-title"
          >
            <div class="flex items-baseline justify-between">
              <h2 id="search-wish-title" class="text-sm font-medium text-ink-900">祝福</h2>
              <span class="text-xs text-ink-400">{{ wishCount }} 条</span>
            </div>
            <div class="mt-3 space-y-3">
              <button
                v-for="wish in result.wishes"
                :key="wish.id"
                type="button"
                class="w-full cursor-pointer rounded-xl border border-line bg-surface p-4 text-left transition hover:border-accent/40 hover:shadow-sm"
                @click="openWish(wish.id)"
              >
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
                  <span class="font-medium text-ink-600">{{ wish.authorName }}</span>
                  <span>{{ formatTime(wish.createdAt) }}</span>
                  <span v-if="wish.hasImage" class="rounded-full bg-canvas px-2 py-0.5"
                    >含图片</span
                  >
                </div>
                <p class="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-800">
                  {{ wish.content }}
                </p>
                <span class="mt-2 block text-xs text-ink-400">
                  {{ wish.replyCount }} 条回复 · 点击查看
                </span>
              </button>
            </div>
          </section>

          <section
            v-if="(tab === 'all' || tab === 'photo') && photoCount"
            class="mt-8"
            aria-labelledby="search-photo-title"
          >
            <div class="flex items-baseline justify-between">
              <h2 id="search-photo-title" class="text-sm font-medium text-ink-900">照片</h2>
              <span class="text-xs text-ink-400">{{ photoCount }} 张</span>
            </div>
            <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <button
                v-for="photo in result.photos"
                :key="photo.id"
                type="button"
                class="group relative aspect-square cursor-pointer overflow-hidden rounded-xl border border-line bg-canvas"
                :aria-label="`查看照片：${photo.description || '无描述'}`"
                @click="openPhoto(photo.id)"
              >
                <img
                  :src="photo.thumbUrl"
                  :alt="photo.description || '相册照片'"
                  loading="lazy"
                  decoding="async"
                  class="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <span
                  class="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/65 to-transparent px-2.5 pt-6 pb-2 text-left text-xs text-white"
                >
                  <span class="line-clamp-1">{{ photo.description || photo.ownerName }}</span>
                </span>
              </button>
            </div>
          </section>
        </template>
      </template>
    </div>
  </PageShell>
</template>
