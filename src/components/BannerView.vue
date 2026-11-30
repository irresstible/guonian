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
  { src: n1 },
  { src: n2 },
  { src: n3 },
  { src: n4 },
]
</script>

<template>
  <!-- 轮播容器：外层只负责水平内边距与无障碍焦点；内层用 aspect-[4/3] 让框体比例严格等于图片比例，避免留白/变形 -->
  <section
    class="mx-auto w-full max-w-3xl px-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
    tabindex="0"
    aria-label="新年图集轮播，可使用左右方向键切换"
    @keydown.left.prevent="carouselRef?.prev()"
    @keydown.right.prevent="carouselRef?.next()"
  >
    <!-- max-w-[736px]：4:3 下高度恰好 552px，与原最大高度一致；移动端则自适应收窄 -->
    <div class="relative mx-auto aspect-4/3 w-full max-w-184 overflow-hidden rounded-2xl border border-line">
      <!-- absolute inset-0：让 carousel 拿到确定高度，容器上的 height:100% 才能解析（父级 auto 时百分比会塌陷为 0） -->
      <el-carousel
        ref="carouselRef"
        class="banner-carousel"
        height="100%"
        :interval="4000"
        arrow="always"
      >
        <el-carousel-item v-for="item in banners" :key="item.src">
          <!-- object-contain：完整显示整张图；框体与图片同为 4:3，故无留白也不变形 -->
          <img :src="item.src" loading="lazy" class="h-full w-full object-contain" />
        </el-carousel-item>
      </el-carousel>
    </div>
  </section>
</template>

<style scoped>
/* Element Plus 给 .el-carousel 设了 position:relative 且样式后注入，这里用更高优先级让它撑满 4:3 外框 */
.banner-carousel {
  position: absolute;
  inset: 0;
}
</style>
