<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Picture } from '@element-plus/icons-vue'
import { ApiRequestError } from '@/api/http'
import { useWishStore } from '@/stores/wish'
import { useUserStore } from '@/stores/user'
import EmojiPicker from '@/components/EmojiPicker.vue'
import FriendMentionPicker from '@/components/FriendMentionPicker.vue'
import type { Wish, WishReply } from '@/types'

// 祝福卡片：许愿墙与用户中心共用；本人可删除，登录后可回复他人的祝福
const props = defineProps<{
  wish: Wish
  // 是否显示编辑/删除按钮
  canManage?: boolean
  // 用户中心额外提供编辑入口
  editable?: boolean
  // 刚发布时短暂高亮
  highlighted?: boolean
  // 是否显示回复入口：仅登录且不是发布者本人
  canReply?: boolean
  // 当前登录账号：用于判断哪条回复可以撤回
  account?: string
}>()

const emit = defineEmits<{
  remove: [wish: Wish]
  edit: [wish: Wish]
}>()

const wishStore = useWishStore()
const user = useUserStore()

// 可回应的表情，与后端校验保持一致
const REACTIONS = ['❤️', '🎉', '👍', '🔥'] as const
// 正在提交的表情：避免连续点击造成重复请求
const reacting = ref<string | null>(null)

// 回复输入框与提交状态
const replying = ref(false)
const replyText = ref('')
const submitting = ref(false)

// 回复动图：本地预览，发送成功后清空
const replyImage = ref<File | null>(null)
const replyPreview = ref('')
const replyImageInput = ref<HTMLInputElement>()
const IMAGE_TYPES = ['image/gif', 'image/webp', 'image/png', 'image/jpeg']
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

const clearReplyImage = () => {
  if (replyPreview.value) URL.revokeObjectURL(replyPreview.value)
  replyImage.value = null
  replyPreview.value = ''
  if (replyImageInput.value) replyImageInput.value.value = ''
}

const onPickReplyImage = (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (!IMAGE_TYPES.includes(file.type)) {
    ElMessage.warning('请选择 GIF、WebP、PNG 或 JPG 图片')
    input.value = ''
    return
  }
  if (file.size > MAX_IMAGE_BYTES) {
    ElMessage.warning('动图需在 2MB 以内')
    input.value = ''
    return
  }
  clearReplyImage()
  replyImage.value = file
  replyPreview.value = URL.createObjectURL(file)
}

onBeforeUnmount(clearReplyImage)

// 无头像时用昵称首字兜底
const initial = (name: string) => name.slice(0, 1)

// 只有本人发的回复允许撤回
const canWithdraw = (reply: WishReply) => !!props.account && reply.author === props.account

const toggleReply = () => {
  replying.value = !replying.value
  if (!replying.value) {
    replyText.value = ''
    clearReplyImage()
    return
  }
  // 打开回复框时默认 @ 上一位，直接接龙
  const last = props.wish.replies[props.wish.replies.length - 1]
  if (last && !replyText.value) replyText.value = `@${last.name} `
}

// 点击某条回复：@ 该楼层并展开输入框
const startReplyTo = (reply: WishReply) => {
  replying.value = true
  replyText.value = `@${reply.name} `
}

// 插入表情：追加到回复内容末尾，超过字数上限则忽略
const appendReplyEmoji = (emoji: string) => {
  if (replyText.value.length + emoji.length > 120) return
  replyText.value += emoji
}

// 插入 @好友：已存在同一 @ 时跳过，避免接龙里重复出现同一个人
const appendReplyMention = (mention: string) => {
  if (replyText.value.includes(mention)) return
  if (replyText.value.length + mention.length > 120) return
  replyText.value += mention
}

// 回车发送：输入法组合中不触发，避免中文选词时误发；提交中也不重复发送
const onReplyEnter = (event: KeyboardEvent) => {
  if (event.isComposing) return
  submitReply()
}

// 回复提交：回车或点发送，成功后就地追加到当前卡片
const submitReply = async () => {
  if (submitting.value) return
  const text = replyText.value.trim()
  if (!text && !replyImage.value) {
    ElMessage.warning('请写下回复或选择一张动图')
    return
  }
  submitting.value = true
  try {
    await wishStore.addReply(props.wish.id, text, replyImage.value)
    replyText.value = ''
    clearReplyImage()
    replying.value = false
    ElMessage.success('回复已发布')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '回复失败，请稍后重试')
  } finally {
    submitting.value = false
  }
}

// 撤回自己的回复
const removeReply = async (reply: WishReply) => {
  try {
    await wishStore.removeReply(props.wish.id, reply.id)
    ElMessage.success('已撤回回复')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '撤回失败，请稍后重试')
  }
}

// 表情互动：显示累计数量与当前用户是否已回应
const reactionCount = (reaction: string) => props.wish.reactionCounts?.[reaction] ?? 0
const hasReacted = (reaction: string) => (props.wish.myReactions ?? []).includes(reaction)

// 一键回应：登录后可点，再次点击同一表情即取消
const react = async (reaction: string) => {
  if (!user.isLoggedIn) {
    ElMessage.warning('登录后才能参与互动')
    return
  }
  if (reacting.value) return
  reacting.value = reaction
  try {
    await wishStore.toggleReaction(props.wish.id, reaction)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '互动失败，请稍后重试')
  } finally {
    reacting.value = null
  }
}

// 分享祝福：复制带 ?wish=id 的链接，打开后自动定位并高亮
const shareWish = async () => {
  const url = `${window.location.origin}/wish?wish=${props.wish.id}`
  try {
    await navigator.clipboard.writeText(url)
    ElMessage.success('分享链接已复制')
  } catch {
    ElMessage.info(`分享链接：${url}`)
  }
}
</script>

<template>
  <article
    class="break-inside-avoid rounded-2xl bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
    :class="highlighted ? 'ring-2 ring-gold-400' : 'ring-1 ring-black/5'"
  >
    <!-- 发布者信息 -->
    <div class="flex items-center gap-3">
      <el-avatar :size="36" :src="wish.avatar || undefined" :alt="wish.name">
        {{ initial(wish.name) }}
      </el-avatar>
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-medium text-ink-800">{{ wish.name }}</p>
        <p class="text-xs text-ink-400">{{ wish.time }}</p>
      </div>
    </div>

    <!-- 祝福正文 -->
    <p
      v-if="wish.content"
      class="mt-3 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-ink-700"
    >
      {{ wish.content }}
    </p>
    <!-- 祝福动图：GIF/WebP 自动播放 -->
    <img
      v-if="wish.image"
      :src="wish.image"
      alt="祝福动图"
      loading="lazy"
      class="mt-3 w-full rounded-xl ring-1 ring-black/5"
    />

    <!-- 表情互动：登录后可一键回应，再次点击取消 -->
    <div class="mt-3 flex flex-wrap items-center gap-1.5">
      <button
        v-for="reaction in REACTIONS"
        :key="reaction"
        type="button"
        class="flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-sm ring-1 transition disabled:cursor-not-allowed disabled:opacity-60"
        :class="
          hasReacted(reaction)
            ? 'bg-brand-50 text-brand-700 ring-brand-200'
            : 'bg-black/5 text-ink-600 ring-transparent hover:bg-black/10'
        "
        :disabled="reacting !== null"
        :title="hasReacted(reaction) ? '取消回应' : '送一个回应'"
        @click="react(reaction)"
      >
        <span>{{ reaction }}</span>
        <span v-if="reactionCount(reaction)" class="text-xs tabular-nums">
          {{ reactionCount(reaction) }}
        </span>
      </button>
    </div>

    <!-- 回复列表：就地追加在祝福条目下 -->
    <ul v-if="wish.replies.length" class="mt-3 space-y-2 border-t border-line pt-3">
      <li v-for="(reply, index) in wish.replies" :key="reply.id" class="flex items-start gap-2">
        <el-avatar :size="24" :src="reply.avatar || undefined" :alt="reply.name">
          {{ initial(reply.name) }}
        </el-avatar>
        <div class="min-w-0 flex-1">
          <p class="text-xs text-ink-400">
            <span class="mr-1 text-[11px]">第 {{ index + 1 }} 楼</span>
            <span class="font-medium text-ink-700">{{ reply.name }}</span>
            <span class="ml-2">{{ reply.time }}</span>
          </p>
          <p
            v-if="reply.content"
            class="mt-0.5 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-ink-700"
          >
            {{ reply.content }}
          </p>
          <img
            v-if="reply.image"
            :src="reply.image"
            alt="回复动图"
            loading="lazy"
            class="mt-1 max-h-40 rounded-lg ring-1 ring-black/5"
          />
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <el-button v-if="canReply" link size="small" @click="startReplyTo(reply)">回复</el-button>
          <el-button
            v-if="canWithdraw(reply)"
            link
            type="danger"
            size="small"
            @click="removeReply(reply)"
          >
            撤回
          </el-button>
        </div>
      </li>
    </ul>

    <!-- 操作栏：分享常驻；本人显示编辑/删除，非本人显示回复 -->
    <div class="mt-3 flex items-center justify-end gap-1 border-t border-line pt-2">
      <el-button link size="small" @click="shareWish">分享</el-button>
      <el-button
        v-if="editable && canManage"
        link
        type="primary"
        size="small"
        @click="emit('edit', wish)"
      >
        编辑
      </el-button>
      <el-button v-if="canManage" link type="danger" size="small" @click="emit('remove', wish)">
        删除
      </el-button>
      <el-button v-if="canReply" link type="primary" size="small" @click="toggleReply">
        {{ replying ? '取消' : `回复${wish.replies.length ? `（${wish.replies.length}）` : ''}` }}
      </el-button>
    </div>

    <!-- 回复输入框：就地展开，不跳转页面 -->
    <div v-if="replying" class="mt-2">
      <!-- 动图预览：发送前可移除 -->
      <div v-if="replyPreview" class="relative mb-2 inline-block">
        <img
          :src="replyPreview"
          alt="回复动图预览"
          class="max-h-32 rounded-lg ring-1 ring-black/5"
        />
        <button
          type="button"
          class="absolute -top-2 -right-2 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-black/60 text-xs text-white transition hover:bg-black/75"
          aria-label="移除动图"
          @click="clearReplyImage"
        >
          ×
        </button>
      </div>
      <div class="flex items-start gap-2">
        <el-input
          v-model="replyText"
          size="small"
          maxlength="120"
          show-word-limit
          placeholder="写下你的回复，可 @ 上一位，回车发送"
          @keyup.enter="onReplyEnter"
        />
        <input
          ref="replyImageInput"
          type="file"
          accept="image/gif,image/webp,image/png,image/jpeg"
          class="hidden"
          @change="onPickReplyImage"
        />
        <button
          type="button"
          class="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-black/5"
          title="添加动图"
          aria-label="添加动图"
          @click="replyImageInput?.click()"
        >
          <el-icon :size="14"><Picture /></el-icon>
        </button>
        <FriendMentionPicker small @select="appendReplyMention" />
        <EmojiPicker small @select="appendReplyEmoji" />
        <el-button type="primary" size="small" :loading="submitting" @click="submitReply">
          发送
        </el-button>
      </div>
    </div>
  </article>
</template>
