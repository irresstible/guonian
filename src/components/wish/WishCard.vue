<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Picture } from '@element-plus/icons-vue'
import { ApiRequestError } from '@/api/http'
import { useWishStore } from '@/stores/wish'
import { useUserStore } from '@/stores/user'
import EmojiPicker from '@/components/common/EmojiPicker.vue'
import FriendMentionPicker from '@/components/common/FriendMentionPicker.vue'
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
// 回复目标：指向某楼层则作为其子回复；null 表示新的根楼层
const replyTo = ref<WishReply | null>(null)

// ---------- 多层折叠楼 ----------
// 根楼层默认只展开前 2 楼，其余收进「展开其余 N 楼」
const floorsExpanded = ref(false)
// 每个带子回复的楼层可单独折叠其子树（默认收起）
const expandedThreads = ref(new Set<number>())
// 子回复缩进限位：超过三层的不再继续右移，避免窄卡片里挤成一条线
const MAX_INDENT_DEPTH = 3

interface ReplyNode {
  reply: WishReply
  children: ReplyNode[]
  depth: number
}

// 由拍平的回复列表构建楼中楼：parentId 指向同卡片内的楼层即为其子回复
const replyRoots = computed<ReplyNode[]>(() => {
  const nodes = new Map<number, ReplyNode>()
  for (const reply of props.wish.replies) {
    nodes.set(reply.id, { reply, children: [], depth: 0 })
  }
  const roots: ReplyNode[] = []
  for (const reply of props.wish.replies) {
    const node = nodes.get(reply.id)!
    const parent = reply.parentId ? nodes.get(reply.parentId) : undefined
    // 父楼层不存在（已撤回/脏数据）时回退为根楼层，保证楼层不丢
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  const assignDepth = (list: ReplyNode[], depth: number) => {
    for (const node of list) {
      node.depth = depth
      assignDepth(node.children, depth + 1)
    }
  }
  assignDepth(roots, 0)
  return roots
})

// 可见根楼层：整体折叠时只显示前 2 楼
const visibleRoots = computed(() =>
  floorsExpanded.value ? replyRoots.value : replyRoots.value.slice(0, 2),
)
// 隐藏的根楼层数：展开时为 0，收起时只算真正被藏住的
const hiddenFloorCount = computed(() =>
  floorsExpanded.value ? 0 : Math.max(0, replyRoots.value.length - 2),
)

// 渲染列表：父楼层展开时递归铺开子回复，深度限位只影响缩进不影响层级本身
const renderFloors = computed(() => {
  const list: { node: ReplyNode; rootIndex: number }[] = []
  const walk = (nodes: ReplyNode[], rootIndex: number) => {
    for (const node of nodes) {
      list.push({ node, rootIndex })
      if (node.children.length && expandedThreads.value.has(node.reply.id)) {
        walk(node.children, rootIndex)
      }
    }
  }
  visibleRoots.value.forEach((node, index) => walk([node], index))
  return list
})

const toggleThread = (id: number) => {
  const next = new Set(expandedThreads.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedThreads.value = next
}

// 展开某楼层到根的全部祖先，保证「回复某楼」后目标可见
const ensureAncestorsExpanded = (replyId: number) => {
  const parentOf = new Map(props.wish.replies.map((r) => [r.id, r.parentId ?? null]))
  let cursor: number | null = parentOf.get(replyId) ?? null
  const next = new Set(expandedThreads.value)
  while (cursor) {
    next.add(cursor)
    cursor = parentOf.get(cursor) ?? null
  }
  expandedThreads.value = next
}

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

const closeReplyBox = () => {
  replying.value = false
  replyTo.value = null
  replyText.value = ''
  clearReplyImage()
}

const toggleReply = () => {
  if (replying.value) {
    closeReplyBox()
    return
  }
  // 新根楼层：不预填 @；想接龙某一楼用楼层行的「回复」
  replying.value = true
  replyTo.value = null
}

// 回复指定楼层：作为其子回复挂载，并保证目标楼层与祖先链可见
const startReplyTo = (node: ReplyNode) => {
  replying.value = true
  replyTo.value = node.reply
  floorsExpanded.value = true
  ensureAncestorsExpanded(node.reply.id)
  if (!replyText.value) replyText.value = `@${node.reply.name} `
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
    await wishStore.addReply(props.wish.id, text, replyImage.value, replyTo.value?.id ?? null)
    replyText.value = ''
    clearReplyImage()
    // 发布后保证新楼层可见：子回复展开其楼层，根楼层展开整体列表
    if (replyTo.value) {
      expandedThreads.value = new Set([...expandedThreads.value, replyTo.value.id])
    } else {
      floorsExpanded.value = true
    }
    replyTo.value = null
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
    class="break-inside-avoid rounded-xl border bg-surface p-5 transition"
    :class="highlighted ? 'border-accent bg-accent-soft/30' : 'border-line'"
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
      class="mt-3 w-full rounded-lg border border-line"
    />

    <!-- 表情互动：登录后可一键回应，再次点击取消 -->
    <div class="mt-3 flex flex-wrap items-center gap-1.5">
      <button
        v-for="reaction in REACTIONS"
        :key="reaction"
        type="button"
        class="flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-sm transition disabled:cursor-not-allowed disabled:opacity-60"
        :class="
          hasReacted(reaction)
            ? 'border-accent bg-accent-soft text-accent-strong'
            : 'border-line bg-canvas text-ink-600 hover:border-ink-300'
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

    <!-- 回复楼：多层嵌套；根楼层默认只展示前 2 楼，带子回复的楼层可单独收起 -->
    <div v-if="replyRoots.length" class="mt-3 space-y-2 border-t border-line pt-3">
      <div
        v-for="{ node, rootIndex } in renderFloors"
        :key="node.reply.id"
        class="flex items-start gap-2"
        :class="node.depth > 0 ? 'border-l-2 border-line pl-3' : ''"
        :style="
          node.depth > 0
            ? { marginLeft: `${Math.min(node.depth, MAX_INDENT_DEPTH) * 12}px` }
            : undefined
        "
      >
        <el-avatar :size="24" :src="node.reply.avatar || undefined" :alt="node.reply.name">
          {{ initial(node.reply.name) }}
        </el-avatar>
        <div class="min-w-0 flex-1">
          <p class="text-xs text-ink-400">
            <span v-if="node.depth === 0" class="mr-1 text-[11px]">第 {{ rootIndex + 1 }} 楼</span>
            <span class="font-medium text-ink-700">{{ node.reply.name }}</span>
            <span class="ml-2">{{ node.reply.time }}</span>
          </p>
          <p
            v-if="node.reply.content"
            class="mt-0.5 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-ink-700"
          >
            {{ node.reply.content }}
          </p>
          <img
            v-if="node.reply.image"
            :src="node.reply.image"
            alt="回复动图"
            loading="lazy"
            class="mt-1 max-h-40 rounded-lg border border-line"
          />
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <!-- 子回复折叠开关：默认收起，点开显示该楼下的整棵子树 -->
          <button
            v-if="node.children.length"
            type="button"
            class="cursor-pointer rounded px-1 text-xs text-ink-400 transition hover:text-accent-strong"
            :aria-expanded="expandedThreads.has(node.reply.id)"
            @click="toggleThread(node.reply.id)"
          >
            {{
              expandedThreads.has(node.reply.id)
                ? '收起回复'
                : `展开 ${node.children.length} 条回复`
            }}
          </button>
          <el-button v-if="canReply" link size="small" @click="startReplyTo(node)">回复</el-button>
          <el-button
            v-if="canWithdraw(node.reply)"
            link
            type="danger"
            size="small"
            @click="removeReply(node.reply)"
          >
            撤回
          </el-button>
        </div>
      </div>

      <!-- 整体折叠：根楼层超过 2 楼时其余收进这里 -->
      <button
        v-if="hiddenFloorCount > 0"
        type="button"
        class="cursor-pointer rounded px-1 text-xs font-medium text-accent-strong transition hover:underline"
        @click="floorsExpanded = true"
      >
        展开其余 {{ hiddenFloorCount }} 楼
      </button>
      <button
        v-else-if="replyRoots.length > 2"
        type="button"
        class="cursor-pointer rounded px-1 text-xs text-ink-400 transition hover:text-accent-strong"
        @click="floorsExpanded = false"
      >
        收起楼层
      </button>
    </div>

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
      <!-- 回复目标：指向楼层时显示，可取消改回根楼层 -->
      <div
        v-if="replyTo"
        class="mb-2 flex items-center gap-1.5 rounded-lg bg-canvas px-2.5 py-1.5 text-xs text-ink-500"
      >
        回复
        <span class="font-medium text-accent-strong">{{ replyTo.name }}</span>
        的楼层，将作为子回复
        <button
          type="button"
          class="ml-auto cursor-pointer rounded px-1 text-ink-400 transition hover:text-ink-700"
          aria-label="取消回复该楼层，改为发布新楼层"
          @click="replyTo = null"
        >
          ×
        </button>
      </div>
      <!-- 动图预览：发送前可移除 -->
      <div v-if="replyPreview" class="relative mb-2 inline-block">
        <img
          :src="replyPreview"
          alt="回复动图预览"
          class="max-h-32 rounded-lg border border-line"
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
