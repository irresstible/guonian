<script setup lang="ts">
// ref：拿到轮播组件实例，用于键盘左右方向键切换
import { ref } from 'vue'
// 导入 4 张轮播图，Vite 会处理成最终 URL（生产环境带哈希）
import n1 from '@/assets/img/n1.jpg'
import n2 from '@/assets/img/n2.jpg'
import n3 from '@/assets/img/n3.jpg'
import n4 from '@/assets/img/n4.jpg'

// 轮播实例：只用到 prev/next 两个方法
const carouselRef = ref<{ prev: () => void; next: () => void }>()

// 轮播数据：图片地址 + 无障碍描述
const banners = [
  { src: n1,   },
  { src: n2, },
  { src: n3,  },
  { src: n4,  },
]
</script>

<template>
  <!-- 轮播容器：宽度限制为 4:3 区域，高度随宽度自适应，保证图片完整显示 -->
  <section
    class="mx-auto w-full max-w-3xl px-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-300"
    tabindex="0"
    aria-label="新年图集轮播，可使用左右方向键切换"
    @keydown.left.prevent="carouselRef?.prev()"
    @keydown.right.prevent="carouselRef?.next()"
  >
    <!-- interval：自动切换间隔；arrow：显示左右切换按钮 -->
    <el-carousel
      ref="carouselRef"
      height="min(552px, calc((100vw - 2rem) * 0.75))"
      :interval="4000"
      arrow="always"
      class="overflow-hidden rounded-2xl shadow-lg"
    >
      <el-carousel-item v-for="item in banners" :key="item.src">
        <!-- object-contain：完整显示整张图，不被裁剪；懒加载减少首屏带宽 -->
        <img :src="item.src"  loading="lazy" class="h-full w-full object-contain" />
      </el-carousel-item>
    </el-carousel>
  </section>
</template>
