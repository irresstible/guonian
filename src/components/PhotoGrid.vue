<script setup lang="ts">
import type { AlbumPhoto } from '@/types'
// 照片权限统一由相册 store 判断：游客与照片非本人只显示下载
import { useAlbumStore } from '@/stores/album'

// 照片网格：相册页与用户中心共用
defineProps<{
  photos: AlbumPhoto[]
}>()

const album = useAlbumStore()

const emit = defineEmits<{
  open: [photo: AlbumPhoto]
  edit: [photo: AlbumPhoto]
  remove: [photo: AlbumPhoto]
  download: [photo: AlbumPhoto]
}>()
</script>

<template>
  <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
    <!-- 上传入口：由使用方通过 prepend 插槽传入 -->
    <li v-if="$slots.prepend">
      <slot name="prepend" />
    </li>

    <li v-for="photo in photos" :key="photo.id" class="group relative">
      <!-- 点击图片打开灯箱预览 -->
      <button
        type="button"
        class="block w-full cursor-pointer overflow-hidden rounded-2xl bg-gold-50 text-left"
        :aria-label="`查看照片：${photo.description || '未命名照片'}`"
        @click="emit('open', photo)"
      >
        <img
          :src="photo.url"
          :alt="photo.description || '相册照片'"
          loading="lazy"
          decoding="async"
          class="aspect-square w-full object-cover transition duration-300 group-hover:scale-105"
        />
        <span
          class="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/60 to-transparent px-3 pt-6 pb-2 text-xs text-white"
        >
          {{ photo.description || '未命名照片' }}
        </span>
      </button>

      <!-- 操作按钮：桌面端悬停显示，移动端常驻 -->
      <div
        class="absolute top-2 right-2 flex gap-1 rounded-lg bg-black/45 px-1 py-0.5 opacity-100 backdrop-blur transition sm:opacity-0 sm:group-hover:opacity-100"
      >
        <button
          v-if="album.canManagePhoto(photo)"
          type="button"
          class="cursor-pointer px-1 text-[11px] text-white/90 hover:text-white"
          @click.stop="emit('edit', photo)"
        >
          编辑
        </button>
        <button
          type="button"
          class="cursor-pointer px-1 text-[11px] text-white/90 hover:text-white"
          @click.stop="emit('download', photo)"
        >
          下载
        </button>
        <button
          v-if="album.canManagePhoto(photo)"
          type="button"
          class="cursor-pointer px-1 text-[11px] text-white/90 hover:text-white"
          @click.stop="emit('remove', photo)"
        >
          删除
        </button>
      </div>
    </li>
  </ul>
</template>
