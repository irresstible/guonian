<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ApiRequestError } from '@/api/http'
import { useWishStore } from '@/stores/wish'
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

// 回复输入框与提交状态
const replying = ref(false)
const replyText = ref('')
const submitting = ref(false)

// 无头像时用昵称首字兜底
const initial = (name: string) => name.slice(0, 1)

// 只有本人发的回复允许撤回
const canWithdraw = (reply: WishReply) => !!props.account && reply.author === props.account

const toggleReply = () => {
  replying.value = !replying.value
  if (!replying.value) replyText.value = ''
}

// 回复提交：回车或点发送，成功后就地追加到当前卡片
const submitReply = async () => {
  const text = replyText.value.trim()
  if (!text) {
    ElMessage.warning('请先写下你的回复')
    return
  }
  submitting.value = true
  try {
    await wishStore.addReply(props.wish.id, text)
    replyText.value = ''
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
    <p class="mt-3 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-ink-700">
      {{ wish.content }}
    </p>

    <!-- 回复列表：就地追加在祝福条目下 -->
    <ul v-if="wish.replies.length" class="mt-3 space-y-2 border-t border-line pt-3">
      <li v-for="reply in wish.replies" :key="reply.id" class="flex items-start gap-2">
        <el-avatar :size="24" :src="reply.avatar || undefined" :alt="reply.name">
          {{ initial(reply.name) }}
        </el-avatar>
        <div class="min-w-0 flex-1">
          <p class="text-xs text-ink-400">
            <span class="font-medium text-ink-700">{{ reply.name }}</span>
            <span class="ml-2">{{ reply.time }}</span>
          </p>
          <p class="mt-0.5 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-ink-700">
            {{ reply.content }}
          </p>
        </div>
        <el-button
          v-if="canWithdraw(reply)"
          link
          type="danger"
          size="small"
          @click="removeReply(reply)"
        >
          撤回
        </el-button>
      </li>
    </ul>

    <!-- 操作栏：分享常驻；本人显示编辑/删除，非本人显示回复 -->
    <div class="mt-3 flex items-center justify-end gap-1 border-t border-line pt-2">
      <el-button link size="small" @click="shareWish">分享</el-button>
      <el-button v-if="editable && canManage" link type="primary" size="small" @click="emit('edit', wish)">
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
    <div v-if="replying" class="mt-2 flex items-start gap-2">
      <el-input
        v-model="replyText"
        size="small"
        maxlength="120"
        show-word-limit
        placeholder="写下你的回复，回车发送"
        @keyup.enter="submitReply"
      />
      <el-button type="primary" size="small" :loading="submitting" @click="submitReply">
        发送
      </el-button>
    </div>
  </article>
</template>
