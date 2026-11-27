<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { AlbumPhoto } from '@/types'
// 照片权限统一由相册 store 判断：游客与照片非本人只保留下载
import { useAlbumStore } from '@/stores/album'

// 照片灯箱：大图预览 + 左右切换 + 编辑/下载/删除入口
const props = defineProps<{
  photos: AlbumPhoto[]
  // 弹窗显隐
  modelValue: boolean
  // 打开时定位到哪张照片
  initialId: number | null
}>()

const album = useAlbumStore()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  edit: [photo: AlbumPhoto]
  remove: [photo: AlbumPhoto]
  download: [photo: AlbumPhoto]
}>()

// 当前索引
const index = ref(0)

// 跟随外部打开动作定位照片
watch(
  () => [props.modelValue, props.initialId] as const,
  ([visible, id]) => {
    if (!visible || id === null) return
    const found = props.photos.findIndex((item) => item.id === id)
    index.value = found >= 0 ? found : 0
  },
  { immediate: true },
)

// 删除照片后照片数量变化，索引越界时回到最后一张；全部删完自动关闭
watch(
  () => props.photos.length,
  (length) => {
    if (!length) {
      emit('update:modelValue', false)
      return
    }
    if (index.value >= length) index.value = length - 1
  },
)

const current = computed(() => props.photos[index.value] ?? null)

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const prev = () => {
  if (index.value > 0) index.value -= 1
}

const next = () => {
  if (index.value < props.photos.length - 1) index.value += 1
}

// 全局键盘：预览打开时左右方向键切换，不依赖焦点位置
const handleKeydown = (event: KeyboardEvent) => {
  if (!props.modelValue) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    prev()
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    next()
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
  <el-dialog
    v-model="visible"
    width="min(960px, 94vw)"
    align-center
    destroy-on-close
    :show-close="false"
    class="photo-lightbox"
  >
    <div v-if="current" class="outline-none" tabindex="0">
      <!-- 顶部信息：描述、日期与页码 -->
      <div class="mb-3 flex items-start justify-between gap-4">
        <div class="min-w-0">
          <p class="truncate text-base font-medium text-ink-800">
            {{ current.description || '未命名照片' }}
          </p>
          <p class="mt-0.5 text-xs text-ink-400">{{ current.createdAt }}</p>
        </div>
        <div class="flex shrink-0 items-center gap-3">
          <span class="text-xs text-ink-400">{{ index + 1 }} / {{ photos.length }}</span>
          <button
            type="button"
            class="cursor-pointer text-2xl leading-none text-ink-400 hover:text-ink-700"
            aria-label="关闭预览"
            @click="visible = false"
          >
            ×
          </button>
        </div>
      </div>

      <!-- 大图区域：左右按钮切换，键盘方向键同样可用 -->
      <div class="relative flex items-center justify-center rounded-2xl bg-gray-950/95">
        <img
          :src="current.url"
          :alt="current.description || '相册照片'"
          class="max-h-[70vh] w-auto max-w-full object-contain"
        />
        <button
          type="button"
          class="absolute left-2 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-black/45 text-2xl text-white transition hover:bg-black/65 disabled:cursor-not-allowed disabled:opacity-30"
          aria-label="上一张"
          :disabled="index === 0"
          @click="prev"
        >
          ‹
        </button>
        <button
          type="button"
          class="absolute right-2 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-black/45 text-2xl text-white transition hover:bg-black/65 disabled:cursor-not-allowed disabled:opacity-30"
          aria-label="下一张"
          :disabled="index === photos.length - 1"
          @click="next"
        >
          ›
        </button>
      </div>

      <!-- 缩略图条：快速跳转，当前张高亮 -->
      <div class="mt-3 flex gap-2 overflow-x-auto pb-1">
        <button
          v-for="(photo, i) in photos"
          :key="photo.id"
          type="button"
          class="h-14 w-14 shrink-0 cursor-pointer overflow-hidden rounded-lg ring-2 transition"
          :class="i === index ? 'ring-brand-500' : 'opacity-70 ring-transparent hover:opacity-100'"
          :aria-label="`查看第 ${i + 1} 张`"
          @click="index = i"
        >
          <img
            :src="photo.url"
            :alt="photo.description || '相册缩略图'"
            loading="lazy"
            class="h-full w-full object-cover"
          />
        </button>
      </div>

      <!-- 底部操作 -->
      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <el-button size="small" @click="emit('download', current)">下载</el-button>
        <el-button v-if="album.canManagePhoto(current)" size="small" @click="emit('edit', current)"
          >编辑描述</el-button
        >
        <el-button
          v-if="album.canManagePhoto(current)"
          size="small"
          type="danger"
          plain
          @click="emit('remove', current)"
          >删除</el-button
        >
      </div>
    </div>
  </el-dialog>
</template>
