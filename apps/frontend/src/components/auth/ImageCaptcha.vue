<script setup lang="ts">
// 图形验证码：图形由后端生成，组件只读取图片并展示，不接触答案。
// captchaId 通过 v-model:id 交给父组件，随登录/注册输入一起提交校验。
// 验证码一次性使用，刷新后旧图立即失效；加载失败时清空 id 并提示重试。
import { onMounted, ref } from 'vue'
import { fetchCaptcha } from '@/api/auth'

// 父组件通过 v-model:id 拿到 captchaId，登录/注册时随用户输入一起提交
const emit = defineEmits<{ (e: 'update:id', value: string): void }>()

// 后端返回的 SVG data URL
const image = ref('')
const loading = ref(false)
const failed = ref(false)

// 刷新入口：按钮点击与父组件 defineExpose 都走这里；loading 中拦截连点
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
    class="flex h-10 w-30 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-line bg-canvas p-0 text-xs text-ink-400"
    title="看不清？点击换一张"
    aria-label="验证码看不清，点击换一张"
    @click="refresh"
  >
    <img v-if="image" :src="image" alt="图形验证码" class="h-full w-full" />
    <span v-else>{{ failed ? '加载失败，点击重试' : '加载中…' }}</span>
  </button>
</template>
