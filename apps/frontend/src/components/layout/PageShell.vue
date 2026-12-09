<script setup lang="ts">
// 统一内容页外框：版心 + 工具行标题（标题在左、操作在右），不再有装饰性标题三件套
// width 控制版心宽度，title 为空时不渲染标题区（如 404 页面）。
// 右侧操作走 actions 插槽，页面正文走默认插槽。
withDefaults(
  defineProps<{
    // 版心宽度与顶栏一致，默认 6xl
    width?: '5xl' | '6xl'
    // 页面标题；不传时不渲染标题区（如 404 页面）
    title?: string
    subtitle?: string
  }>(),
  { width: '6xl', title: '', subtitle: '' },
)
</script>

<template>
  <main class="min-h-[calc(100vh-3.5rem)] px-4 pt-8 pb-12 md:pt-10">
    <div :class="width === '5xl' ? 'mx-auto w-full max-w-5xl' : 'mx-auto w-full max-w-6xl'">
      <!-- 工具行：标题与副标题在左，右侧操作由 actions 插槽传入 -->
      <header v-if="title" class="flex flex-wrap items-end justify-between gap-4">
        <div class="min-w-0">
          <h1 class="text-2xl font-semibold text-ink-900">{{ title }}</h1>
          <p v-if="subtitle" class="mt-1.5 text-sm text-ink-500">{{ subtitle }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <slot name="actions" />
        </div>
      </header>

      <slot />
    </div>
  </main>
</template>
