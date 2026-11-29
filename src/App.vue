<script setup lang="ts">
// 顶部导航栏
import HeaderView from '@/components/HeaderView.vue'
// 底部信息栏
import FooterView from '@/components/FooterView.vue'
// 右侧快捷入口：桌面端竖排图标，移动端悬浮按钮
import SideDock from '@/components/SideDock.vue'
</script>

<template>
  <!-- 页面外壳：顶部栏 + 路由出口 + 页脚 + 右侧快捷栏 -->
  <HeaderView />
  <RouterView />
  <FooterView />
  <SideDock />
</template>

<style scoped></style>
