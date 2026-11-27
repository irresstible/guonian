<script setup lang="ts">
import { onMounted, ref } from 'vue'

// 父组件通过 v-model:code 拿到当前验证码答案，用于本地校验
const emit = defineEmits<{ (e: 'update:code', value: string): void }>()

// 去掉容易混淆的 I、O、0、1
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const WIDTH = 120
const HEIGHT = 40

const canvasRef = ref<HTMLCanvasElement>()

const random = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min

const createCode = () => {
  let result = ''
  for (let i = 0; i < 4; i++) {
    result += CHARS[random(0, CHARS.length - 1)]
  }
  return result
}

const draw = (value: string) => {
  const canvas = canvasRef.value
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return

  // 按设备像素比放大画布，避免高分屏下文字发虚
  const dpr = window.devicePixelRatio || 1
  canvas.width = WIDTH * dpr
  canvas.height = HEIGHT * dpr
  canvas.style.width = `${WIDTH}px`
  canvas.style.height = `${HEIGHT}px`
  ctx.scale(dpr, dpr)

  // 背景
  ctx.fillStyle = '#f3f4f6'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  // 干扰线
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = `rgba(${random(120, 200)}, ${random(120, 200)}, ${random(120, 200)}, 0.6)`
    ctx.beginPath()
    ctx.moveTo(random(0, WIDTH), random(0, HEIGHT))
    ctx.lineTo(random(0, WIDTH), random(0, HEIGHT))
    ctx.stroke()
  }

  // 字符：随机字号、颜色、旋转角度
  for (let i = 0; i < value.length; i++) {
    ctx.save()
    const fontSize = random(22, 28)
    ctx.font = `bold ${fontSize}px Arial`
    ctx.fillStyle = `rgb(${random(30, 120)}, ${random(30, 120)}, ${random(30, 120)})`
    ctx.translate(12 + i * 27, HEIGHT / 2 + fontSize / 3)
    ctx.rotate((random(-20, 20) * Math.PI) / 180)
    ctx.fillText(value.charAt(i), 0, 0)
    ctx.restore()
  }

  // 干扰点
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = `rgba(${random(0, 255)}, ${random(0, 255)}, ${random(0, 255)}, 0.5)`
    ctx.beginPath()
    ctx.arc(random(0, WIDTH), random(0, HEIGHT), 1, 0, Math.PI * 2)
    ctx.fill()
  }
}

// 刷新：生成新答案 → 重绘 → 同步给父组件
const refresh = () => {
  const value = createCode()
  draw(value)
  emit('update:code', value)
}

onMounted(refresh)

// 暴露给父组件：校验失败或提交后调用 refresh() 换一张
defineExpose({ refresh })
</script>

<template>
  <canvas
    ref="canvasRef"
    title="看不清？点击换一张"
    class="cursor-pointer rounded-md border border-gray-200"
    @click="refresh"
  />
</template>
