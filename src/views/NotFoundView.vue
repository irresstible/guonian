<script setup lang="ts">
// 404 页面：未知路由统一渲染，提供回首页和去祝福墙两个出口
import PageShell from '@/components/PageShell.vue'
</script>

<template>
  <PageShell>
    <section class="flex flex-col items-center justify-center py-20 text-center">
      <p class="text-8xl font-bold leading-none text-brand-600/20">404</p>
      <h1 class="mt-4 text-2xl font-semibold text-ink-900">页面找不到了</h1>
      <p class="mt-3 text-sm text-ink-500">链接可能已失效，或页面已经被移除</p>
      <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
        <RouterLink to="/">
          <el-button type="primary" round> 返回首页 </el-button>
        </RouterLink>
        <RouterLink to="/wish">
          <el-button round>去祝福墙</el-button>
        </RouterLink>
      </div>
    </section>
  </PageShell>
</template>
