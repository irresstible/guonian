<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ChatDotRound, Star, StarFilled } from '@element-plus/icons-vue'
import type { AlbumPhoto } from '@/types'
import { ApiRequestError } from '@/api/http'
// 照片权限统一由相册 store 判断：游客与照片非本人只显示下载
import { useAlbumStore } from '@/stores/album'
import { useUserStore } from '@/stores/user'

// 照片网格：相册页与用户中心共用
defineProps<{
  photos: AlbumPhoto[]
}>()

const album = useAlbumStore()
const user = useUserStore()

// 正在提交的照片 id：避免连续点击重复请求
const liking = ref<number | null>(null)

// 喜欢照片：登录后可点，再次点击取消
const toggleLike = async (photo: AlbumPhoto) => {
  if (!user.isLoggedIn) {
    ElMessage.warning('登录后才能喜欢照片')
    return
  }
  if (liking.value !== null) return
  liking.value = photo.id
  try {
    await album.toggleLike(photo.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
  } finally {
    liking.value = null
  }
}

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
        class="block w-full cursor-pointer overflow-hidden rounded-xl bg-canvas text-left"
        :aria-label="`查看照片：${photo.description || '未命名照片'}`"
        @click="emit('open', photo)"
      >
        <img
          :src="photo.thumbUrl || photo.url"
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

      <!-- 互动区：喜欢与评论数，点击不打开大图 -->
      <div class="absolute top-2 left-2 flex items-center gap-1">
        <button
          type="button"
          class="flex cursor-pointer items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[11px] text-white/90 backdrop-blur transition hover:bg-black/60 disabled:cursor-not-allowed disabled:opacity-60"
          :disabled="liking === photo.id"
          :aria-label="photo.liked ? '取消喜欢' : '喜欢这张照片'"
          :title="photo.liked ? '取消喜欢' : '喜欢这张照片'"
          @click.stop="toggleLike(photo)"
        >
          <el-icon :size="12" :class="photo.liked ? 'text-rose-300' : ''">
            <StarFilled v-if="photo.liked" />
            <Star v-else />
          </el-icon>
          <span v-if="photo.likeCount">{{ photo.likeCount }}</span>
        </button>
        <button
          v-if="photo.comments?.length"
          type="button"
          class="flex cursor-pointer items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[11px] text-white/90 backdrop-blur transition hover:bg-black/60"
          title="查看评论"
          @click.stop="emit('open', photo)"
        >
          <el-icon :size="12"><ChatDotRound /></el-icon>
          <span>{{ photo.comments.length }}</span>
        </button>
      </div>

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
