<script setup lang="ts">
// 顶部导航栏
import HeaderView from '@/components/HeaderView.vue'
// 底部信息栏
import FooterView from '@/components/FooterView.vue'
</script>

<template>
  <!-- 页面外壳：导航 + 路由出口 + 页脚 -->
  <HeaderView />
  <RouterView />
  <FooterView />
</template>

<style scoped></style>
