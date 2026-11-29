<script setup lang="ts">
// 页脚年份自动跟随当前时间
const year = new Date().getFullYear()
// 联系邮箱：反馈与合作都走这个地址
const contactEmail = 'newsyear@outlook.com'
</script>

<template>
  <!-- 页脚只保留品牌、简介与联系方式，页面入口统一由右侧快捷栏承担 -->
  <footer class="border-t border-line bg-canvas">
    <div
      class="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:flex-row sm:items-start sm:justify-between"
    >
      <div>
        <p class="text-base font-semibold text-ink-800">一起过新年</p>
        <p class="mt-2 max-w-sm text-sm leading-6 text-ink-500">
          写下祝福，许下心愿，把新年的温暖留在这里。
        </p>
      </div>

      <div class="text-sm">
        <p class="font-medium text-ink-800">联系我们</p>
        <a
          :href="`mailto:${contactEmail}`"
          class="mt-3 inline-flex items-center gap-1.5 text-ink-500 no-underline transition hover:text-brand-600"
        >
          <el-icon><Message /></el-icon>
          {{ contactEmail }}
        </a>
        <p class="mt-3 text-xs leading-5 text-ink-400">问题反馈、合作交流，欢迎来信。</p>
      </div>
    </div>

    <div class="border-t border-line py-4">
      <p class="text-center text-xs text-ink-400">© {{ year }} 一起过新年 · 保留所有权利</p>
    </div>
  </footer>
</template>
