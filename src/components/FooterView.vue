<script setup lang="ts">
const year = new Date().getFullYear()

/** 快捷导航 */
const navLinks = [
  { label: '首页', to: '/' },
  { label: '祝福许愿墙', to: '/wish' },
  { label: '聊天室', to: '/chat' },
  { label: '新年相册', to: '/album' },
  { label: '用户中心', to: '/user' },
]
</script>

<template>
  <!-- 页脚 -->
  <footer class="border-t border-line bg-canvas">
    <div class="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-10 sm:flex-row sm:justify-between">
      <div>
        <p class="text-base font-semibold text-ink-800">一起过新年</p>
        <p class="mt-2 max-w-xs text-sm leading-6 text-ink-500">
          美好的过去，更好的未来。<br />
          写下祝福、许下心愿，把新年的每一刻都留下来。
        </p>
      </div>

      <div class="flex gap-12">
        <div>
          <p class="text-sm font-medium text-ink-800">快捷导航</p>
          <ul class="mt-3 space-y-2 text-sm text-ink-500">
            <li v-for="link in navLinks" :key="link.to">
              <RouterLink :to="link.to" class="transition hover:text-brand-600">
                {{ link.label }}
              </RouterLink>
            </li>
          </ul>
        </div>

        <div>
          <p class="text-sm font-medium text-ink-800">联系我们</p>
          <ul class="mt-3 space-y-2 text-sm text-ink-500">
            <li class="flex items-center gap-1.5">
              <el-icon><Message /></el-icon>
              newsyear@outlook.com
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div class="border-t border-line py-4">
      <p class="text-center text-xs text-ink-400">© {{ year }} 一起过新年 · 保留所有权利</p>
    </div>
  </footer>
</template>
