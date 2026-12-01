<script setup lang="ts">
// 统一加载占位：网格砖块（相册/照片条）或卡片行（祝福列表），替代各页面各写一套骨架
withDefaults(
  defineProps<{
    count?: number
    variant?: 'tile' | 'card'
  }>(),
  { count: 8, variant: 'tile' },
)
</script>

<template>
  <div v-if="variant === 'tile'" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
    <div v-for="i in count" :key="i" class="aspect-square animate-pulse rounded-xl bg-canvas" />
  </div>
  <div v-else class="space-y-3">
    <div v-for="i in count" :key="i" class="rounded-xl border border-line bg-surface p-5">
      <el-skeleton animated :rows="3" />
    </div>
  </div>
</template>
