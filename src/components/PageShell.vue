<script setup lang="ts">
// 统一页面外框：背景、版心、标题区一次搞定，页面只关心内容与右侧操作
withDefaults(
  defineProps<{
    // warm：许愿墙/聊天室使用的暖白背景；gradient：相册/用户中心使用的渐变背景
    variant?: 'warm' | 'gradient'
    // 版心宽度与导航、页脚保持一致，默认 6xl
    width?: '5xl' | '6xl'
    // 页面标题；不传时不渲染标题区（如 404 页面）
    title?: string
    subtitle?: string
    // center：标题居中（用户中心）；left：标题靠左，右侧可放操作
    align?: 'left' | 'center'
  }>(),
  { variant: 'warm', width: '6xl', title: '', subtitle: '', align: 'left' },
)
</script>

<template>
  <main
    class="relative min-h-[calc(100vh-4rem)] px-4 py-12"
    :class="
      variant === 'gradient' ? 'bg-linear-to-b from-brand-50 via-gold-50 to-canvas' : 'bg-canvas'
    "
  >
    <div :class="width === '6xl' ? 'mx-auto w-full max-w-6xl' : 'mx-auto w-full max-w-5xl'">
      <!-- 标题区：标题、装饰线、副标题，右侧操作由 actions 插槽传入 -->
      <header
        v-if="title"
        class="flex flex-wrap gap-4"
        :class="
          align === 'center' ? 'flex-col items-center text-center' : 'items-end justify-between'
        "
      >
        <div>
          <h1 class="text-3xl font-bold text-brand-700">{{ title }}</h1>
          <span
            class="mt-3 block h-1 w-16 rounded-full bg-linear-to-r from-brand-600 to-gold-400"
            :class="align === 'center' ? 'mx-auto' : ''"
          ></span>
          <p v-if="subtitle" class="mt-3 text-sm text-ink-500">{{ subtitle }}</p>
        </div>
        <slot name="actions" />
      </header>

      <slot />
    </div>
  </main>
</template>
