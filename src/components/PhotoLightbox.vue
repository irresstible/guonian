<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Star, StarFilled } from '@element-plus/icons-vue'
import type { AlbumPhoto, PhotoComment } from '@/types'
import { ApiRequestError } from '@/api/http'
// 照片权限统一由相册 store 判断：游客与照片非本人只保留下载
import { useAlbumStore } from '@/stores/album'
import { useUserStore } from '@/stores/user'

// 照片灯箱：大图预览 + 左右切换 + 编辑/下载/删除入口
const props = defineProps<{
  photos: AlbumPhoto[]
  // 弹窗显隐
  modelValue: boolean
  // 打开时定位到哪张照片
  initialId: number | null
}>()

const album = useAlbumStore()
const user = useUserStore()

// 喜欢提交状态与双击动画
const liking = ref(false)
const burst = ref(false)
let burstTimer: number | undefined

const playBurst = () => {
  burst.value = true
  if (burstTimer) window.clearTimeout(burstTimer)
  burstTimer = window.setTimeout(() => {
    burst.value = false
  }, 700)
}

// 喜欢照片：登录后可点，再次点击取消
const toggleLike = async () => {
  const photo = current.value
  if (!photo) return
  if (!user.isLoggedIn) {
    ElMessage.warning('登录后才能喜欢照片')
    return
  }
  if (liking.value) return
  liking.value = true
  try {
    await album.toggleLike(photo.id)
    if (photo.liked) playBurst()
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
  } finally {
    liking.value = false
  }
}

// 双击大图：已喜欢时只给动画反馈，未喜欢时补一次喜欢
const likeByDoubleClick = () => {
  const photo = current.value
  if (!photo) return
  if (!user.isLoggedIn) {
    ElMessage.warning('登录后才能喜欢照片')
    return
  }
  if (photo.liked) {
    playBurst()
    return
  }
  void toggleLike()
}

// 评论输入与提交状态
const commentText = ref('')
const commenting = ref(false)

// 仅评论作者本人显示删除
const canRemoveComment = (comment: PhotoComment) =>
  !!user.isLoggedIn && !!comment.author && comment.author === user.account

const submitComment = async () => {
  const photo = current.value
  if (!photo) return
  const text = commentText.value.trim()
  if (!text) {
    ElMessage.warning('请写下评论内容')
    return
  }
  commenting.value = true
  try {
    await album.addComment(photo.id, text)
    commentText.value = ''
    ElMessage.success('评论已发布')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '评论失败，请稍后重试')
  } finally {
    commenting.value = false
  }
}

const removeComment = async (comment: PhotoComment) => {
  const photo = current.value
  if (!photo) return
  try {
    await album.removeComment(photo.id, comment.id)
    ElMessage.success('评论已删除')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '删除失败，请稍后重试')
  }
}

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  edit: [photo: AlbumPhoto]
  remove: [photo: AlbumPhoto]
  download: [photo: AlbumPhoto]
}>()

// 当前索引
const index = ref(0)

// 切换照片时清空未发送的评论，避免发到另一张照片
watch(index, () => {
  commentText.value = ''
})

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
onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
  if (burstTimer) window.clearTimeout(burstTimer)
})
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
          class="max-h-[70vh] w-auto max-w-full object-contain select-none"
          title="双击喜欢"
          @dblclick="likeByDoubleClick"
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

        <!-- 双击反馈：喜欢时从中心放大淡出 -->
        <span
          v-if="burst"
          class="like-burst pointer-events-none absolute inset-0 flex items-center justify-center text-8xl text-white drop-shadow-lg"
        >
          ★
        </span>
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

      <!-- 评论：登录后可发布，本人可删除 -->
      <div class="mt-3 border-t border-line pt-3">
        <p class="mb-2 text-sm font-medium text-ink-700">
          评论 {{ current.comments?.length || 0 }}
        </p>
        <ul v-if="current.comments?.length" class="max-h-40 space-y-2 overflow-y-auto pr-1">
          <li v-for="comment in current.comments" :key="comment.id" class="flex items-start gap-2">
            <el-avatar :size="24" :src="comment.avatar || undefined" :alt="comment.name">
              {{ comment.name.slice(0, 1) }}
            </el-avatar>
            <div class="min-w-0 flex-1">
              <p class="text-xs text-ink-400">
                <span class="font-medium text-ink-700">{{ comment.name }}</span>
                <span class="ml-2">{{ comment.time }}</span>
              </p>
              <p
                class="mt-0.5 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-ink-700"
              >
                {{ comment.content }}
              </p>
            </div>
            <el-button
              v-if="canRemoveComment(comment)"
              link
              type="danger"
              size="small"
              @click="removeComment(comment)"
            >
              删除
            </el-button>
          </li>
        </ul>
        <p v-else class="text-xs text-ink-400">还没有评论，来说两句吧</p>

        <div v-if="user.isLoggedIn" class="mt-2 flex items-start gap-2">
          <el-input
            v-model="commentText"
            size="small"
            maxlength="200"
            show-word-limit
            placeholder="写下你的评论，回车发送"
            @keyup.enter="submitComment"
          />
          <el-button type="primary" size="small" :loading="commenting" @click="submitComment">
            发送
          </el-button>
        </div>
        <p v-else class="mt-2 text-xs text-ink-400">登录后可参与评论</p>
      </div>

      <!-- 底部操作 -->
      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <el-button size="small" @click="toggleLike">
          <el-icon class="mr-1" :class="current.liked ? 'text-rose-500' : ''">
            <StarFilled v-if="current.liked" />
            <Star v-else />
          </el-icon>
          {{ current.liked ? '已喜欢' : '喜欢' }}
          <span v-if="current.likeCount" class="ml-1 text-ink-400">{{ current.likeCount }}</span>
        </el-button>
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

<style scoped>
@keyframes like-burst {
  0% {
    transform: scale(0.4);
    opacity: 0;
  }
  30% {
    transform: scale(1.15);
    opacity: 1;
  }
  70% {
    transform: scale(1);
    opacity: 1;
  }
  100% {
    transform: scale(1.4);
    opacity: 0;
  }
}

.like-burst {
  animation: like-burst 0.7s ease-out forwards;
}
</style>
