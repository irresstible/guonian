<script setup lang="ts">
// 顶部导航栏：品牌 + 主导航 + 账号区
import HeaderView from '@/components/layout/HeaderView.vue'
// 底部信息栏：一行式页脚
import FooterView from '@/components/layout/FooterView.vue'
// 移动端底部 TabBar
import AppTabBar from '@/components/layout/AppTabBar.vue'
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
  <!-- 跳转主内容：键盘用户可跳过导航，仅聚焦时可见 -->
  <a
    href="#app-main"
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:bg-accent focus:px-3 focus:py-1.5 focus:text-sm focus:font-medium focus:text-white"
  >
    跳到主内容
  </a>
  <!-- 页面外壳：顶栏 + 路由出口 + 页脚 + 移动端 TabBar -->
  <HeaderView v-if="!isAuthPage" />
  <div id="app-main">
    <RouterView />
  </div>
  <FooterView v-if="!isAuthPage && !isChatPage" />
  <AppTabBar v-if="!isAuthPage" />
</template>

<style scoped></style>
