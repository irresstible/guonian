<template>
  <PageShell>
    <!-- Hero：左文右图，文字是主角 -->
    <section class="grid items-center gap-10 lg:grid-cols-[1fr_380px]">
      <div>
        <p class="text-sm text-ink-500">写祝福 · 聊近况 · 存照片</p>
        <h1
          class="mt-3 text-3xl leading-tight font-semibold tracking-tight text-ink-900 sm:text-4xl"
        >
          写下祝福，把温暖留在这里
        </h1>
        <p class="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-600">
          写下一句祝福，聊一句近况，留住一张照片。日子里的温暖，都值得留在这里。
        </p>
        <div class="mt-6 flex flex-wrap gap-3">
          <RouterLink
            :to="writeCta.to"
            class="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white no-underline transition hover:bg-accent-strong"
          >
            {{ writeCta.label }}
          </RouterLink>
          <RouterLink
            to="/album"
            class="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink-700 no-underline transition hover:border-ink-300"
          >
            看看相册
          </RouterLink>
        </div>
      </div>
      <!-- 桌面专属配图：小屏不渲染源，避免 display:none 仍拉取 54KB 大图 -->
      <picture>
        <source media="(min-width: 1024px)" :srcset="homeBg" />
        <img
          src="data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBwAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA="
          alt=""
          class="hidden aspect-4/3 w-full rounded-2xl border border-line object-cover lg:block"
          fetchpriority="high"
        />
      </picture>
    </section>

    <!-- 倒计时：独立信息条 -->
    <section class="mt-10">
      <CountDown />
    </section>

    <!-- 数据统计条：一行三项，替代原来的三块统计卡 -->
    <section
      class="mt-10 grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-surface py-4"
    >
      <template v-if="wishStore.loading || album.loading">
        <div v-for="i in 3" :key="i" class="flex flex-col items-center gap-2">
          <span class="h-6 w-10 animate-pulse rounded bg-canvas"></span>
          <span class="h-3 w-8 animate-pulse rounded bg-canvas"></span>
        </div>
      </template>
      <template v-else>
        <div class="text-center">
          <p class="text-xl font-semibold text-ink-900 tabular-nums">{{ wishStore.total }}</p>
          <p class="mt-0.5 text-xs text-ink-500">祝福</p>
        </div>
        <div class="text-center">
          <p class="text-xl font-semibold text-ink-900 tabular-nums">{{ album.photos.length }}</p>
          <p class="mt-0.5 text-xs text-ink-500">照片</p>
        </div>
        <div class="text-center">
          <p class="text-xl font-semibold text-ink-900 tabular-nums">{{ chat.friends.length }}</p>
          <p class="mt-0.5 text-xs text-ink-500">好友</p>
        </div>
      </template>
    </section>

    <!-- 动态区：最新祝福（2/3）+ 最新照片（1/3） -->
    <section class="mt-12 grid gap-10 pb-4 lg:grid-cols-3">
      <div class="lg:col-span-2">
        <div class="flex items-end justify-between gap-4">
          <div>
            <h2 class="text-lg font-semibold text-ink-900">最新祝福</h2>
            <p class="mt-1 text-sm text-ink-500">看看大家写下的心愿</p>
          </div>
          <RouterLink to="/wish" class="text-sm text-accent-strong no-underline hover:underline">
            查看全部
          </RouterLink>
        </div>

        <SkeletonGrid
          v-if="wishStore.loading && !wishStore.wishes.length"
          variant="card"
          :count="2"
        />
        <EmptyState
          v-else-if="wishFailed"
          icon="ChatLineSquare"
          text="祝福加载失败，请检查网络后重试"
          retryable
          @retry="loadHome"
        />
        <ul v-else-if="latestWishes.length" class="mt-5 grid gap-3 sm:grid-cols-2">
          <li
            v-for="wish in latestWishes"
            :key="wish.id"
            class="rounded-xl border border-line bg-surface p-4"
          >
            <div class="flex items-center gap-3">
              <el-avatar :size="34" :src="wish.avatar || undefined" :alt="wish.name">
                {{ wish.name.slice(0, 1) }}
              </el-avatar>
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-ink-800">{{ wish.name }}</p>
                <p class="text-xs text-ink-400">{{ wish.time }}</p>
              </div>
            </div>
            <p class="mt-3 line-clamp-3 text-sm leading-relaxed text-ink-700">
              {{ wish.content }}
            </p>
          </li>
        </ul>

        <RouterLink
          v-else
          to="/wish"
          class="mt-5 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-surface/60 py-10 text-sm text-ink-500 no-underline transition hover:border-accent hover:text-accent-strong"
        >
          <el-icon :size="24"><EditPen /></el-icon>
          还没有祝福，来写下第一条吧
        </RouterLink>
      </div>

      <div>
        <div class="flex items-end justify-between gap-4">
          <div>
            <h2 class="text-lg font-semibold text-ink-900">最新照片</h2>
            <p class="mt-1 text-sm text-ink-500">大家分享的瞬间</p>
          </div>
          <RouterLink to="/album" class="text-sm text-accent-strong no-underline hover:underline">
            进入相册
          </RouterLink>
        </div>

        <SkeletonGrid
          v-if="album.loading && !album.photos.length"
          variant="tile"
          :count="4"
        />
        <EmptyState
          v-else-if="albumFailed"
          class="mt-5"
          icon="Picture"
          text="照片加载失败，请检查网络后重试"
          retryable
          @retry="loadHome"
        />
        <ul v-else-if="latestPhotos.length" class="mt-5 grid grid-cols-2 gap-3">
          <li v-for="photo in latestPhotos" :key="photo.id">
            <RouterLink
              to="/album"
              class="group block overflow-hidden rounded-xl border border-line bg-surface no-underline"
              :aria-label="`查看照片：${photo.description || '未命名照片'}`"
            >
              <img
                :src="photo.url"
                :alt="photo.description || '相册照片'"
                loading="lazy"
                decoding="async"
                class="aspect-square w-full object-cover transition duration-300 group-hover:scale-105"
              />
              <span class="block truncate bg-surface px-3 py-2 text-xs text-ink-500">
                {{ photo.description || '未命名照片' }}
              </span>
            </RouterLink>
          </li>
        </ul>

        <!-- 空相册引导：纯 CSS 拍立得插画，零图片请求 -->
        <div
          v-else
          class="mt-5 flex flex-col items-center rounded-xl border border-dashed border-line bg-linear-to-b from-canvas to-surface px-5 py-7 text-center"
        >
          <!-- 叠放的拍立得：纯 CSS 绘制，无图片请求 -->
          <div class="relative h-24 w-40" aria-hidden="true">
            <span
              class="absolute top-3 left-1 h-20 w-14 -rotate-12 rounded-md border border-line bg-white shadow-sm"
            ></span>
            <span
              class="absolute top-3 right-1 h-20 w-14 rotate-12 rounded-md border border-line bg-white shadow-sm"
            ></span>
            <span
              class="absolute top-1 left-1/2 h-20 w-14 -translate-x-1/2 rounded-md border border-line bg-white p-1.5 shadow-md"
            >
              <span
                class="flex h-12 w-full items-center justify-center rounded bg-accent-soft text-accent-strong"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.6"
                  class="h-6 w-6"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M12 20.5S4.5 15.6 4.5 9.9A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7.5 2.3c0 5.7-7.5 10.6-7.5 10.6Z"
                  />
                </svg>
              </span>
              <span class="mx-auto mt-1.5 block h-1 w-8 rounded-full bg-line"></span>
            </span>
          </div>

          <p class="mt-4 text-sm font-medium text-ink-800">相册还在等第一张照片</p>
          <p class="mt-1 text-xs text-ink-400">上传一张照片，把这一刻留在这里</p>
          <RouterLink
            to="/album"
            class="mt-4 inline-flex items-center gap-1 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white no-underline transition hover:bg-accent-strong"
          >
            去相册上传
            <span aria-hidden="true">→</span>
          </RouterLink>
        </div>
      </div>
    </section>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import CountDown from '@/components/common/CountDown.vue'
import PageShell from '@/components/layout/PageShell.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import SkeletonGrid from '@/components/common/SkeletonGrid.vue'
import { useWishStore } from '@/stores/wish'
import { useAlbumStore } from '@/stores/album'
import { useChatStore } from '@/stores/chat'
import { useUserStore } from '@/stores/user'
// 首页桌面专属配图：Vite 处理成最终 URL，配合 <picture> 只在 ≥1024px 下发
import homeBg from '@/assets/img/bg1.jpg'

const wishStore = useWishStore()
const album = useAlbumStore()
const chat = useChatStore()
const user = useUserStore()

// 游客 CTA 直达登录并携带回跳；登录后回到祝福墙恢复草稿并聚焦发布器
const writeCta = computed(() =>
  user.isLoggedIn
    ? { to: '/wish', label: '写下祝福' }
    : {
        to: `/login?redirect=${encodeURIComponent('/wish?intent=publish')}`,
        label: '登录后写祝福',
      },
)

// 加载与失败状态：列表与统计区展示骨架，失败展示可重试空态
const wishFailed = ref(false)
const albumFailed = ref(false)
const loadHome = () => {
  wishFailed.value = false
  albumFailed.value = false
  wishStore.load().catch(() => {
    wishFailed.value = true
  })
  album.load().catch(() => {
    albumFailed.value = true
  })
  chat.load().catch(() => undefined)
}
onMounted(loadHome)

// 首页只展示最新 3 条祝福与 8 张照片，减少首屏请求与渲染量
const latestWishes = computed(() => wishStore.wishes.slice(0, 3))
const latestPhotos = computed(() => album.photos.slice(0, 8))
</script>
