<script setup lang="ts">
// 顶部导航栏：品牌 + 主导航 + 账号区
import HeaderView from '@/components/HeaderView.vue'
// 底部信息栏：一行式页脚
import FooterView from '@/components/FooterView.vue'
// 移动端底部 TabBar
import AppTabBar from '@/components/AppTabBar.vue'
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()

// 认证三页是独立布局：自带品牌栏，不带全局顶栏、页脚与 TabBar
const isAuthPage = computed(() =>
  ['login', 'register', 'forgot-password'].includes(route.name as string),
)
// 聊天室是应用壳：有顶栏，但不渲染页脚
const isChatPage = computed(() => route.name === 'chat')
</script>

<template>
  <!-- 页面外壳：顶栏 + 路由出口 + 页脚 + 移动端 TabBar -->
  <HeaderView v-if="!isAuthPage" />
  <RouterView />
  <FooterView v-if="!isAuthPage && !isChatPage" />
  <AppTabBar v-if="!isAuthPage" />
</template>

<style scoped></style>
