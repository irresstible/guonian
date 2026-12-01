<script setup lang="ts">
// 全站页脚：品牌标语、联系邮箱与版权年份组成的一行式信息栏。
// 页面层负责在聊天室等全屏场景不渲染本组件。
// 版权年份；跨年后需重新进入页面才会更新
const year = new Date().getFullYear()
// 联系邮箱：反馈与合作都走这个地址
const contactEmail = 'newsyear@outlook.com'
</script>

<template>
  <!-- 一行式页脚：品牌 · 邮箱 · 版权；聊天室不渲染 -->
  <footer class="border-t border-line bg-surface">
    <div
      class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-5 pb-[calc(1.25rem+3.5rem+env(safe-area-inset-bottom))] text-xs text-ink-400 md:pb-5"
    >
      <p class="flex items-center gap-2">
        <span class="text-sm font-medium text-ink-700">一起过新年</span>
        <span>写祝福 · 聊近况 · 存照片</span>
      </p>
      <p class="flex items-center gap-3">
        <a
          href="https://github.com/irresstible/guonian#readme"
          target="_blank"
          rel="noopener noreferrer"
          class="no-underline transition hover:text-accent-strong"
        >
          隐私说明与使用条款
        </a>
        <a
          :href="`mailto:${contactEmail}`"
          class="no-underline transition hover:text-accent-strong"
        >
          {{ contactEmail }}
        </a>
        <span>© {{ year }} 保留所有权利</span>
      </p>
    </div>
  </footer>
</template>
