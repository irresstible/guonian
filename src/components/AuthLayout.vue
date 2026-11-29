<script setup lang="ts">
// 认证页统一布局：背景图 + 半透明卡片 + 标题区与底部链接插槽
defineProps<{
  // 背景图地址，由各页面传入自己的图片
  background: string
}>()
</script>

<template>
  <div
    class="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-cover bg-center px-4 pt-8 pb-20 sm:justify-start sm:pt-10 sm:pb-24 supports-[height:100dvh]:min-h-[calc(100dvh-4rem)] xl:pb-10"
    :style="{ backgroundImage: `url(${background})` }"
  >
    <div
      class="w-full max-w-sm rounded-3xl bg-white/55 px-5 py-8 shadow-xl backdrop-blur sm:px-8 sm:py-10"
    >
      <slot name="title" />
      <slot name="subtitle" />
      <slot />
      <slot name="footer" />
    </div>
  </div>
</template>

<style scoped>
/* 卡片背景较透时，加深输入文字、占位符和字段名，保证可读性 */
:deep(.el-input__inner) {
  font-size: 15px;
  color: #111827;
}

:deep(.el-input__inner::placeholder) {
  color: #4b5563;
}

:deep(.el-form-item__label) {
  font-weight: 600;
  color: #111827;
}
</style>
