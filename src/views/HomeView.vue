<template>
  <PageShell variant="warm">
    <!-- Hero：背景图 + 主标题 + 两个主入口 -->
    <section
      class="relative overflow-hidden rounded-[28px] shadow-[0_24px_60px_-24px_rgba(120,53,15,0.55)] ring-1 ring-black/5"
    >
      <img
        :src="homeBg"
        alt="新年背景"
        class="h-80 w-full object-cover sm:h-105 lg:h-120"
        fetchpriority="high"
      />
      <div
        class="pointer-events-none absolute inset-0 bg-linear-to-b from-black/55 via-black/15 to-black/45"
      ></div>

      <span
        class="absolute top-5 left-5 inline-flex items-center gap-2 rounded-full bg-black/35 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm"
      >
        <span class="h-1.5 w-1.5 rounded-full bg-gold-300"></span>
        新年的钟声即将敲响
      </span>

      <div class="absolute inset-x-0 bottom-0 px-6 pb-7 sm:px-10 sm:pb-10">
        <h1 class="text-2xl font-bold text-white drop-shadow-sm sm:text-4xl">
          写下祝福，把温暖留在这里
        </h1>
        <p class="mt-2 max-w-xl text-sm text-white/85 sm:text-base">
          写下一句祝福，聊一句近况，留住一张年味照片。愿新的一年事事顺意。
        </p>
        <div class="mt-5 flex flex-wrap gap-3">
          <RouterLink
            to="/wish"
            class="rounded-full bg-brand-600 px-5 py-2.5 text-sm font-medium text-white no-underline shadow-lg shadow-brand-900/20 transition hover:bg-brand-700"
          >
            写下新年祝福
          </RouterLink>
          <RouterLink
            to="/album"
            class="rounded-full bg-white/90 px-5 py-2.5 text-sm font-medium text-ink-800 no-underline backdrop-blur transition hover:bg-white"
          >
            看看相册
          </RouterLink>
        </div>
      </div>
    </section>

    <!-- 倒计时：独立区块，不再压在背景图上 -->
    <section class="pt-12">
      <CountDown />
    </section>

    <!-- 数据概览：祝福、照片与好友数量 -->
    <section class="mt-8 grid grid-cols-3 gap-3">
      <div class="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-black/5">
        <p class="text-2xl font-semibold text-brand-600">{{ wishStore.wishes.length }}</p>
        <p class="mt-1 text-xs text-ink-500">祝福</p>
      </div>
      <div class="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-black/5">
        <p class="text-2xl font-semibold text-brand-600">{{ album.photos.length }}</p>
        <p class="mt-1 text-xs text-ink-500">照片</p>
      </div>
      <div class="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-black/5">
        <p class="text-2xl font-semibold text-brand-600">{{ chat.friends.length }}</p>
        <p class="mt-1 text-xs text-ink-500">好友</p>
      </div>
    </section>

    <!-- 最新祝福：只展示最近 3 条，更多去许愿墙 -->
    <section class="mt-14">
      <div class="flex items-end justify-between gap-4">
        <div>
          <h2 class="text-xl font-semibold text-ink-900">最新祝福</h2>
          <p class="mt-1.5 text-sm text-ink-500">看看大家写下的新年心愿</p>
        </div>
        <RouterLink to="/wish" class="text-sm text-brand-600 no-underline hover:text-brand-700">
          查看全部
        </RouterLink>
      </div>

      <ul v-if="latestWishes.length" class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="wish in latestWishes"
          :key="wish.id"
          class="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5"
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
        class="mt-6 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gold-200 bg-gold-50/60 py-10 text-sm text-gold-700 no-underline transition hover:border-gold-400"
      >
        <el-icon :size="26"><EditPen /></el-icon>
        还没有祝福，来写下第一条吧
      </RouterLink>
    </section>

    <!-- 年味图集：优先展示相册最新 8 张，空相册回退到内置轮播 -->
    <section class="mt-14 pb-4">
      <div class="flex items-end justify-between gap-4">
        <div>
          <h2 class="text-xl font-semibold text-ink-900">年味图集</h2>
          <p class="mt-1.5 text-sm text-ink-500">大家分享的新年瞬间</p>
        </div>
        <RouterLink to="/album" class="text-sm text-brand-600 no-underline hover:text-brand-700">
          进入相册
        </RouterLink>
      </div>

      <ul v-if="latestPhotos.length" class="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <li v-for="photo in latestPhotos" :key="photo.id">
          <RouterLink
            to="/album"
            class="group block overflow-hidden rounded-2xl bg-gold-50 no-underline"
            :aria-label="`查看照片：${photo.description || '未命名照片'}`"
          >
            <img
              :src="photo.url"
              :alt="photo.description || '相册照片'"
              loading="lazy"
              decoding="async"
              class="aspect-square w-full object-cover transition duration-300 group-hover:scale-105"
            />
            <span
              class="block truncate bg-white px-3 py-2 text-xs text-ink-500"
            >
              {{ photo.description || '未命名照片' }}
            </span>
          </RouterLink>
        </li>
      </ul>

      <BannerView v-else class="mt-6" />
    </section>
  </PageShell>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import BannerView from '@/components/BannerView.vue'
import CountDown from '@/components/CountDown.vue'
import PageShell from '@/components/PageShell.vue'
import { useWishStore } from '@/stores/wish'
import { useAlbumStore } from '@/stores/album'
import { useChatStore } from '@/stores/chat'
// 首页背景图：Vite 处理成最终 URL 后绑定到 img
import homeBg from '@/assets/img/bg1.jpg'

const wishStore = useWishStore()
const album = useAlbumStore()
const chat = useChatStore()

// 首页只展示最新 3 条祝福与 8 张照片，减少首屏请求与渲染量
const latestWishes = computed(() => wishStore.wishes.slice(0, 3))
const latestPhotos = computed(() => album.photos.slice(0, 8))

onMounted(() => {
  // 并行加载，单个接口失败不影响其他区块
  wishStore.load().catch(() => undefined)
  album.load().catch(() => undefined)
  chat.load().catch(() => undefined)
})
</script>
