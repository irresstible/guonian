<template>
  <div class="bg-canvas">
    <!-- Hero：完整展示背景图，只在左上角加局部渐变保证徽标可读 -->
    <section class="mx-auto w-full max-w-6xl px-4 pt-6">
      <div
        class="relative overflow-hidden rounded-[28px] shadow-[0_24px_60px_-24px_rgba(120,53,15,0.55)] ring-1 ring-black/5"
      >
        <img :src="homeBg" alt="新年背景" class="h-75 w-full object-cover sm:h-105 lg:h-120" />
        <div
          class="pointer-events-none absolute inset-0 bg-linear-to-br from-black/40 via-transparent to-transparent"
        ></div>

        <span
          class="absolute top-5 left-5 inline-flex items-center gap-2 rounded-full bg-black/35 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-gold-300"></span>
          新年的钟声即将敲响
        </span>
      </div>
    </section>

    <!-- 倒计时：独立区块，不再压在背景图上 -->
    <section class="mx-auto w-full max-w-6xl px-4 pt-12">
      <CountDown />
    </section>

    <!-- 年味图集 -->
    <section class="mx-auto w-full max-w-6xl px-4 py-14">
      <div class="flex items-end justify-between gap-4">
        <div>
          <h2 class="text-xl font-semibold text-ink-900">年味图集</h2>
          <p class="mt-1.5 text-sm text-ink-500">一起看看新年的精彩瞬间，左右切换查看</p>
        </div>
        <span class="hidden text-xs text-ink-400 sm:block">共 {{ galleryCount }} 张</span>
      </div>

      <BannerView class="mt-6" />
    </section>
  </div>
</template>

<script setup lang="ts">
import BannerView from '@/components/BannerView.vue'
import CountDown from '@/components/CountDown.vue'
// 首页背景图：Vite 处理成最终 URL 后绑定到 img
import homeBg from '@/assets/img/bg1.jpg'

// 与 BannerView 内的图片数量保持一致
const galleryCount = 4
</script>
