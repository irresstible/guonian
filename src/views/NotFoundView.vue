<script setup lang="ts">
// 404 页面：未知路由统一兜底渲染，提供回首页和去祝福墙两个出口。
// 复用 PageShell 保持版心与留白一致；不传 title，因此不渲染标题区。
import PageShell from '@/components/layout/PageShell.vue'
</script>

<template>
  <PageShell>
    <section class="flex flex-col items-center justify-center py-20 text-center">
      <!-- 线性小景：迷路的页签 -->
      <svg
        class="h-20 w-20 text-ink-300"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path
          d="M4 5.5A1.5 1.5 0 0 1 5.5 4h5L13 7h5.5A1.5 1.5 0 0 1 20 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13Z"
        />
        <path d="M10.5 13.2c.3-1 1.2-1.7 2.3-1.7 1.3 0 2.4.9 2.4 2.1 0 1.4-1.6 1.6-2.3 2.6" />
        <path d="M12.9 18.6v.2" />
      </svg>
      <p class="mt-6 text-8xl leading-none font-semibold text-ink-200 tabular-nums">404</p>
      <h1 class="mt-4 text-2xl font-semibold text-ink-900">页面找不到了</h1>
      <p class="mt-3 text-sm text-ink-500">链接可能已失效，或页面已经被移除</p>
      <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
        <RouterLink to="/">
          <el-button type="primary"> 返回首页 </el-button>
        </RouterLink>
        <RouterLink to="/wish">
          <el-button>去祝福墙</el-button>
        </RouterLink>
      </div>
    </section>
  </PageShell>
</template>
