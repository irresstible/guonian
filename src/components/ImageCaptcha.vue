<script setup lang="ts">
import { onMounted, ref } from 'vue'
// 图形验证码由后端生成：组件只读取图片并展示，不接触答案
import { fetchCaptcha } from '@/api/auth'

// 父组件通过 v-model:id 拿到 captchaId，登录/注册时随用户输入一起提交
const emit = defineEmits<{ (e: 'update:id', value: string): void }>()

// 后端返回的 SVG data URL
const image = ref('')
const loading = ref(false)
const failed = ref(false)

// 刷新：重新向后端要一张验证码，旧验证码随即失效（一次性使用）
const refresh = async () => {
  if (loading.value) return
  loading.value = true
  failed.value = false
  try {
    const data = await fetchCaptcha()
    image.value = data.image
    emit('update:id', data.captchaId)
  } catch {
    image.value = ''
    failed.value = true
    emit('update:id', '')
  } finally {
    loading.value = false
  }
}

onMounted(refresh)

// 暴露给父组件：提交失败后调用 refresh() 换一张
defineExpose({ refresh })
</script>

<template>
  <button
    type="button"
    class="flex h-10 w-30 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-gray-100 p-0 text-xs text-gray-500"
    title="看不清？点击换一张"
    @click="refresh"
  >
    <img v-if="image" :src="image" alt="图形验证码" class="h-full w-full" />
    <span v-else>{{ failed ? '加载失败，点击重试' : '加载中…' }}</span>
  </button>
</template>
