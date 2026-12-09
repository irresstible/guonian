<script setup lang="ts">
// 认证页统一布局：分栏式——左品牌栏（桌面）+ 右表单区；移动端只有表单与顶部小 logo。
// 表单内容全部由插槽注入（title/subtitle/默认/footer），布局本身不感知具体业务。
</script>

<template>
  <div class="grid min-h-dvh lg:grid-cols-[2fr_3fr]">
    <!-- 品牌栏：纯色瓷面，移动端隐藏 -->
    <aside class="hidden flex-col justify-between border-r border-line bg-canvas p-10 lg:flex">
      <div class="flex items-center gap-2.5">
        <img
          src="@/assets/img/logo.jpg"
          alt="一起过新年 logo"
          class="h-9 w-9 rounded-full object-cover"
        />
        <span class="font-semibold text-ink-900">一起过新年</span>
      </div>
      <div>
        <p class="text-2xl leading-snug font-semibold text-ink-900">
          写下祝福，<br />把温暖留在这里。
        </p>
        <p class="mt-3 text-sm text-ink-500">写祝福、聊近况、存照片，常年的小站。</p>
      </div>
      <p class="text-xs text-ink-300">newsyear@outlook.com</p>
    </aside>

    <!-- 表单区：实底面板，保证可读性 -->
    <main class="flex items-center justify-center px-4 py-12 sm:px-8">
      <div class="w-full max-w-sm">
        <div class="mb-8 flex items-center gap-2.5 lg:hidden">
          <img
            src="@/assets/img/logo.jpg"
            alt="一起过新年 logo"
            class="h-9 w-9 rounded-full object-cover"
          />
          <span class="font-semibold text-ink-900">一起过新年</span>
        </div>
        <slot name="title" />
        <slot name="subtitle" />
        <slot />
        <slot name="footer" />
      </div>
    </main>
  </div>
</template>
