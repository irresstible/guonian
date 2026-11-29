<script setup lang="ts">
// computed：好友筛选/消息分组；nextTick：消息渲染后滚到底部；onUnmounted：清理轮询
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
// ElMessage：添加好友、发送失败的轻提示；ElMessageBox：删除好友前二次确认
import { ElMessage, ElMessageBox } from 'element-plus'
// 好友与聊天数据来自全局 store，聊天室独立使用，不与祝福关联
import { useChatStore } from '@/stores/chat'
import { useUserStore } from '@/stores/user'
import type { ChatMessage } from '@/types'
// 好友申请：服务端存储，发送后需对方同意
import {
  acceptFriendRequest as acceptFriendRequestApi,
  fetchFriendProfile,
  fetchFriendRequests,
  rejectFriendRequest as rejectFriendRequestApi,
  sendFriendRequest as sendFriendRequestApi,
} from '@/api/chat'
import type { FriendProfileDto, FriendRequestDto } from '@/api/chat'
// 接口错误：展示服务端返回的具体原因
import { ApiRequestError } from '@/api/http'
// 实时事件：好友申请/好友关系变化时立即刷新
import { onRealtime } from '@/realtime'
// 公共页面外框（含标题）
import PageShell from '@/components/PageShell.vue'
// 表情库：复用到聊天输入框
import EmojiPicker from '@/components/EmojiPicker.vue'

const chat = useChatStore()
const user = useUserStore()

// 聊天输入框
const draft = ref('')
// 每个好友保留未发送草稿，切换会话时自动恢复
const drafts = ref<Record<number, string>>({})
// 快捷祝福弹层与消息回应提交状态
const phraseVisible = ref(false)
const reactionBusy = ref(false)

// 好友资料卡
const profileVisible = ref(false)
const profileLoading = ref(false)
const friendProfile = ref<FriendProfileDto | null>(null)
let profileRequestId = 0

// 快捷祝福语：点一下追加到输入框
const QUICK_PHRASES = [
  '新年快乐！',
  '万事顺意，平安喜乐',
  '除夕快乐，一起吃饺子呀',
  '新的一年一起加油',
]
// 与后端保持一致的可回应表情
const REACTION_EMOJIS = ['❤️', '🎉', '👍', '🔥']

watch(
  () => chat.activeFriendId,
  (next, prev) => {
    if (prev !== null) drafts.value[prev] = draft.value
    draft.value = next !== null ? (drafts.value[next] ?? '') : ''
  },
)
// 消息列表 DOM，用于滚动到底部
const messageListRef = ref<HTMLElement>()
// 移动端：false 显示会话列表，true 显示聊天面板
const showChat = ref(false)
// 好友搜索
const friendKeyword = ref('')
// 添加好友弹窗
const addFriendVisible = ref(false)
const newFriendName = ref('')
// 好友申请：服务端按当前账号返回待处理列表
const requests = ref<FriendRequestDto[]>([])
const requestVisible = ref(false)
// 轮询定时器：实时通道之外的兜底同步
let syncTimer: number | undefined
// 实时事件退订函数
let stopRealtime: (() => void) | undefined
// 当前账号收到的待处理申请
const incomingRequests = computed(() => requests.value.filter((item) => item.to === user.account))

// 拉取待处理的好友申请
const loadRequests = async () => {
  if (!user.isLoggedIn) {
    requests.value = []
    return
  }
  try {
    const { requests: list } = await fetchFriendRequests()
    requests.value = list
  } catch {
    requests.value = []
  }
}

// 切换账号后重新读取申请列表
watch(
  () => user.account,
  () => {
    loadRequests()
  },
)

// 申请时间：ISO 转本地「年/月/日 时:分」
const formatRequestTime = (iso: string) => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}

const myInitial = computed(() => (user.profile.nickname || user.account).slice(0, 1))

// 会话列表筛选
const filteredFriends = computed(() => {
  const kw = friendKeyword.value.trim()
  if (!kw) return chat.friends
  return chat.friends.filter(
    (friend) => friend.name.includes(kw) || (friend.account ?? '').includes(kw),
  )
})

// 会话顺序：最近有新消息的排前面，没有消息的排后面
const sortedFriends = computed(() =>
  [...filteredFriends.value].sort((a, b) => {
    const aLast = chat.lastMessage(a.id)?.id ?? 0
    const bLast = chat.lastMessage(b.id)?.id ?? 0
    if (aLast !== bLast) return bLast - aLast
    return a.name.localeCompare(b.name, 'zh-CN')
  }),
)

// 按日期分组，插入日期分隔线
const messageGroups = computed(() => {
  const groups: { date: string; messages: ChatMessage[] }[] = []
  for (const message of chat.activeMessages) {
    const date = message.date ?? '更早'
    const last = groups[groups.length - 1]
    if (last && last.date === date) last.messages.push(message)
    else groups.push({ date, messages: [message] })
  }
  return groups
})

// 本地日期，避免 toISOString 的时区偏移
const todayKey = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`
}

const dateLabel = (date?: string) => {
  if (!date) return '更早'
  return date === todayKey() ? '今天' : date
}

// 会话列表时间：今天显示时分，昨天显示「昨天」，更早显示日期
const listTime = (friendId: number) => {
  const message = chat.lastMessage(friendId)
  if (!message) return ''
  if (!message.date) return message.time
  if (message.date === todayKey()) return message.time
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const key = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(
    yesterday.getDate(),
  ).padStart(2, '0')}`
  return message.date === key ? '昨天' : message.date
}

// 滚动到最新一条消息
const scrollToBottom = async () => {
  await nextTick()
  const el = messageListRef.value
  if (el) el.scrollTop = el.scrollHeight
}

// 定时同步：页面隐藏时暂停，回到前台立即补一次
const syncNow = () => {
  if (document.hidden) return
  chat.refresh().catch(() => undefined)
  loadRequests()
}

const handleVisibility = () => {
  if (!document.hidden) syncNow()
}

// 进入页面：桌面端直接显示会话并标记已读；实时推送为主，30 秒轮询兜底
onMounted(async () => {
  const isDesktop = window.matchMedia('(min-width: 768px)').matches
  showChat.value = isDesktop
  await chat.load().catch(() => ElMessage.error('聊天数据加载失败，请稍后重试'))
  // 桌面端默认展示第一个会话：加载消息并标记已读；移动端等用户主动选择
  if (isDesktop && chat.activeFriendId) await chat.selectFriend(chat.activeFriendId)
  await loadRequests()
  scrollToBottom()
  syncTimer = window.setInterval(syncNow, 30000)
  document.addEventListener('visibilitychange', handleVisibility)
  // 好友申请/好友关系变化：实时刷新申请列表
  stopRealtime = onRealtime((event) => {
    if (event.type === 'friend') loadRequests()
  })
})

// 离开页面停止轮询与实时订阅
onUnmounted(() => {
  if (syncTimer) window.clearInterval(syncTimer)
  stopRealtime?.()
  document.removeEventListener('visibilitychange', handleVisibility)
})

// 切换好友、收到新消息后都滚到底部
watch(() => chat.activeFriendId, scrollToBottom)
watch(() => chat.activeMessages.length, scrollToBottom)

// 选择好友：打开会话并清掉这个好友的未读
const selectFriend = async (id: number) => {
  await chat.selectFriend(id).catch(() => undefined)
  chat.markRead(id)
  showChat.value = true
  scrollToBottom()
}

// 好友资料卡：仅好友关系可读取，服务端会再次校验
const openFriendProfile = async () => {
  const friend = chat.activeFriend
  if (!friend) return

  const requestId = ++profileRequestId
  profileVisible.value = true
  profileLoading.value = true
  friendProfile.value = null
  try {
    const { profile } = await fetchFriendProfile(friend.id)
    if (requestId === profileRequestId) friendProfile.value = profile
  } catch (error) {
    if (requestId === profileRequestId) {
      profileVisible.value = false
      ElMessage.error(error instanceof ApiRequestError ? error.message : '资料加载失败，请稍后重试')
    }
  } finally {
    if (requestId === profileRequestId) profileLoading.value = false
  }
}

// 手机号账号中间四位打码，避免资料卡直接暴露完整号码
const maskedAccount = computed(() => {
  const account = friendProfile.value?.account ?? ''
  return /^\d{11}$/.test(account) ? `${account.slice(0, 3)}****${account.slice(7)}` : account
})

// 成为好友天数：按自然日计算，当天算 1 天
const friendDays = computed(() => {
  const since = friendProfile.value?.friendSince
  if (!since) return 0
  const time = new Date(since).getTime()
  if (Number.isNaN(time)) return 0
  return Math.max(1, Math.floor((Date.now() - time) / 86_400_000) + 1)
})

const formatProfileDate = (iso: string) => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

// 切换会话时关闭资料卡，避免显示上一个好友的信息
watch(
  () => chat.activeFriendId,
  () => {
    profileVisible.value = false
  },
)

// 发送消息：Enter 发送，Shift+Enter 换行
const send = async () => {
  const text = draft.value.trim()
  if (!text || !chat.activeFriend) return
  try {
    await chat.sendMessage(text)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '消息发送失败，请稍后重试')
    return
  }
  draft.value = ''
  if (chat.activeFriendId !== null) delete drafts.value[chat.activeFriendId]
  scrollToBottom()
}

// 回车处理：中文输入法组合中的回车用于选词，不能触发发送
const handleEnter = (event: Event | KeyboardEvent) => {
  if (!(event instanceof KeyboardEvent)) return
  if (event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  send()
}

// 插入表情：追加到输入框末尾，超过上限则忽略
const appendEmoji = (emoji: string) => {
  if (draft.value.length + emoji.length > 500) return
  draft.value += emoji
}

// 快捷祝福：追加后关闭弹层
const appendPhrase = (phrase: string) => {
  if (draft.value.length + phrase.length > 500) return
  draft.value += phrase
  phraseVisible.value = false
}

// 消息回应：双方都能添加/取消
const toggleReaction = async (message: ChatMessage, emoji: string) => {
  if (reactionBusy.value) return
  reactionBusy.value = true
  try {
    await chat.toggleReaction(message.id, emoji)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
  } finally {
    reactionBusy.value = false
  }
}

// 删除当前好友：连带聊天记录一起清理，移动端删除后回到列表
const removeActiveFriend = async () => {
  const friend = chat.activeFriend
  if (!friend) return
  try {
    await ElMessageBox.confirm(
      `确定删除好友「${friend.name}」吗？双方的好友关系与聊天记录都会移除，且不可恢复`,
      '提示',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }
  try {
    await chat.removeFriend(friend.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '删除失败，请稍后重试')
    return
  }
  showChat.value = false
  ElMessage.success('已删除好友')
}

// 打开添加好友弹窗时清空上次输入
const openAddFriend = () => {
  newFriendName.value = ''
  addFriendVisible.value = true
}

// 发起好友申请：账号是否存在、是否已是好友由服务端校验
const confirmAddFriend = async () => {
  const account = newFriendName.value.trim()
  if (!account) {
    ElMessage.warning('请输入对方注册账号')
    return
  }
  try {
    await sendFriendRequestApi(account)
  } catch (error) {
    ElMessage.warning(error instanceof ApiRequestError ? error.message : '申请发送失败，请稍后重试')
    return
  }
  addFriendVisible.value = false
  ElMessage.success('好友申请已发送，等待对方同意')
}

// 同意申请：服务端建立双向好友关系，随后重新加载会话列表
const acceptRequest = async (request: FriendRequestDto) => {
  if (request.to !== user.account) return

  let friendId: number | null = null
  try {
    const { friend } = await acceptFriendRequestApi(request.id)
    friendId = friend?.id ?? null
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '处理失败，请稍后重试')
    return
  }

  await loadRequests()
  await chat.reload(true).catch(() => undefined)
  const friend =
    chat.friends.find((item) => item.id === friendId) ??
    chat.friends.find((item) => item.account === request.from)
  if (friend) {
    await chat.selectFriend(friend.id).catch(() => undefined)
    chat.markRead(friend.id)
    showChat.value = true
  }
  ElMessage.success(`已同意 ${request.fromName} 的好友申请`)
  if (!incomingRequests.value.length) requestVisible.value = false
}

// 拒绝申请：服务端标记为已拒绝，不建立好友关系
const rejectRequest = async (request: FriendRequestDto) => {
  try {
    await rejectFriendRequestApi(request.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
    return
  }
  await loadRequests()
  ElMessage.success('已拒绝该申请')
  if (!incomingRequests.value.length) requestVisible.value = false
}
</script>

<template>
  <PageShell title="聊天室" subtitle="和好友聊聊近况，消息仅你和好友可见">
    <template #actions>
      <el-button type="primary" round @click="openAddFriend">添加好友</el-button>
    </template>

    <section class="mt-6 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
      <div class="flex h-140 max-h-[calc(100dvh-10rem)] min-h-80">
        <!-- 会话列表 -->
        <aside
          class="w-full shrink-0 flex-col border-b border-line md:flex md:w-72 md:border-r md:border-b-0"
          :class="showChat ? 'hidden md:flex' : 'flex'"
        >
          <div class="border-b border-line p-3">
            <el-input v-model="friendKeyword" placeholder="搜索好友" clearable size="small" />
          </div>

          <!-- 好友申请：有待处理申请时显示数量角标 -->
          <button
            type="button"
            class="flex w-full cursor-pointer items-center gap-3 border-b border-line px-3 py-3 text-left transition hover:bg-brand-50/60"
            @click="requestVisible = true"
          >
            <span
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold-100 text-sm font-medium text-gold-700"
            >
              新
            </span>
            <span class="flex-1 text-sm text-ink-700">好友申请</span>
            <span
              v-if="incomingRequests.length"
              class="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-500 px-1.5 text-[11px] leading-none text-white"
            >
              {{ incomingRequests.length > 99 ? '99+' : incomingRequests.length }}
            </span>
          </button>

          <ul class="flex-1 overflow-y-auto">
            <li
              v-for="friend in sortedFriends"
              :key="friend.id"
              class="cursor-pointer px-3 py-3 transition"
              :class="friend.id === chat.activeFriendId ? 'bg-brand-50/80' : 'hover:bg-brand-50/60'"
              @click="selectFriend(friend.id)"
            >
              <div class="flex items-center gap-3">
                <span
                  class="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-brand-500 to-gold-400 text-sm font-medium text-white"
                >
                  {{ friend.name.slice(0, 1) }}
                  <span
                    v-if="chat.unreadByFriend(friend.id)"
                    class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] leading-none text-white ring-2 ring-white"
                  >
                    {{
                      chat.unreadByFriend(friend.id) > 99 ? '99+' : chat.unreadByFriend(friend.id)
                    }}
                  </span>
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <p class="truncate text-sm font-medium text-ink-800">{{ friend.name }}</p>
                    <span class="shrink-0 text-[11px] text-ink-400">
                      {{ listTime(friend.id) }}
                    </span>
                  </div>
                  <p class="mt-0.5 truncate text-xs text-ink-400">
                    {{ chat.lastMessage(friend.id)?.content ?? '暂无消息' }}
                  </p>
                </div>
              </div>
            </li>

            <li v-if="!filteredFriends.length" class="px-4 py-10 text-center text-xs text-ink-400">
              {{ friendKeyword ? '没有匹配的好友' : '还没有好友，点右上角添加' }}
            </li>
          </ul>
        </aside>

        <!-- 会话面板 -->
        <div class="min-w-0 flex-1 flex-col" :class="showChat ? 'flex' : 'hidden md:flex'">
          <!-- 会话标题：移动端提供返回列表 -->
          <div class="flex items-center gap-2 border-b border-line px-4 py-3">
            <button
              type="button"
              class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-xl text-ink-500 hover:bg-brand-50 md:hidden"
              aria-label="返回会话列表"
              @click="showChat = false"
            >
              ‹
            </button>
            <button
              type="button"
              class="group min-w-0 cursor-pointer rounded-lg px-1 py-0.5 text-left transition hover:bg-brand-50 disabled:cursor-default disabled:hover:bg-transparent"
              :disabled="!chat.activeFriend"
              @click="openFriendProfile"
            >
              <p class="truncate text-sm font-medium text-ink-800 group-hover:text-brand-600">
                {{ chat.activeFriend?.name ?? '选择一个好友' }}
              </p>
              <p class="text-[11px] text-ink-400">
                {{ chat.activeFriend ? '点击查看资料卡片' : '选择一个好友开始聊天' }}
              </p>
            </button>

            <!-- 删除好友：放在会话标题栏，避免误触，移动端也可用 -->
            <el-button
              v-if="chat.activeFriend"
              link
              type="danger"
              size="small"
              class="ml-auto shrink-0"
              @click="removeActiveFriend"
            >
              删除好友
            </el-button>
          </div>

          <!-- 消息区：按日期分组 -->
          <div ref="messageListRef" class="flex-1 space-y-3 overflow-y-auto bg-canvas px-4 py-4">
            <template v-if="chat.activeFriend">
              <p v-if="!chat.activeMessages.length" class="pt-10 text-center text-xs text-ink-400">
                还没有消息，打个招呼吧
              </p>

              <template v-for="group in messageGroups" :key="group.date">
                <p class="py-1 text-center text-[11px] text-ink-400">
                  {{ dateLabel(group.date) }}
                </p>

                <div
                  v-for="message in group.messages"
                  :key="message.id"
                  class="flex items-end gap-2"
                  :class="chat.isMine(message) ? 'flex-row-reverse' : 'flex-row'"
                >
                  <el-avatar
                    :size="28"
                    :src="chat.isMine(message) ? user.profile.avatar || undefined : undefined"
                    :alt="chat.isMine(message) ? '我' : chat.activeFriend.name"
                  >
                    {{ chat.isMine(message) ? myInitial : chat.activeFriend.name.slice(0, 1) }}
                  </el-avatar>
                  <div
                    class="max-w-3/4"
                    :class="chat.isMine(message) ? 'items-end text-right' : 'items-start'"
                  >
                    <div
                      class="rounded-2xl px-3 py-2 text-sm wrap-break-word whitespace-pre-wrap"
                      :class="
                        chat.isMine(message)
                          ? 'rounded-br-sm bg-brand-600 text-white'
                          : 'rounded-bl-sm bg-white text-ink-800 ring-1 ring-black/5'
                      "
                    >
                      {{ message.content }}
                    </div>
                    <!-- 表情回应：点击已回应可取消 -->
                    <div
                      class="mt-1 flex flex-wrap items-center gap-1"
                      :class="chat.isMine(message) ? 'justify-end' : 'justify-start'"
                    >
                      <button
                        v-for="reaction in message.reactions ?? []"
                        :key="reaction.emoji"
                        type="button"
                        class="flex cursor-pointer items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[11px] ring-1 transition"
                        :class="
                          reaction.mine
                            ? 'text-brand-600 ring-brand-300'
                            : 'text-ink-500 ring-black/5'
                        "
                        :title="reaction.mine ? '取消回应' : '回应'"
                        @click="toggleReaction(message, reaction.emoji)"
                      >
                        <span>{{ reaction.emoji }}</span>
                        <span v-if="reaction.count">{{ reaction.count }}</span>
                      </button>
                      <el-popover placement="top" trigger="click" :width="140">
                        <template #reference>
                          <button
                            type="button"
                            class="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-white text-xs text-ink-400 ring-1 ring-black/5 transition hover:text-ink-700"
                            title="添加回应"
                          >
                            ＋
                          </button>
                        </template>
                        <div class="flex justify-around">
                          <button
                            v-for="emoji in REACTION_EMOJIS"
                            :key="emoji"
                            type="button"
                            class="cursor-pointer text-lg transition hover:scale-110"
                            @click="toggleReaction(message, emoji)"
                          >
                            {{ emoji }}
                          </button>
                        </div>
                      </el-popover>
                    </div>
                    <span class="mt-1 block text-[11px] text-ink-400">{{ message.time }}</span>
                  </div>
                </div>
              </template>
            </template>
          </div>

          <!-- 输入区：支持表情、快捷祝福与按好友保留草稿 -->
          <div class="flex items-end gap-2 border-t border-line px-4 py-3">
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <el-input
                v-model="draft"
                type="textarea"
                :autosize="{ minRows: 1, maxRows: 4 }"
                resize="none"
                maxlength="500"
                placeholder="输入消息，Enter 发送，Shift+Enter 换行"
                :disabled="!chat.activeFriend"
                @keydown.enter="handleEnter"
              />
              <div class="flex items-center gap-1">
                <EmojiPicker small @select="appendEmoji" />
                <el-popover
                  v-model:visible="phraseVisible"
                  placement="top-start"
                  trigger="click"
                  :width="220"
                >
                  <template #reference>
                    <button
                      type="button"
                      class="cursor-pointer rounded-full px-2 py-0.5 text-xs text-ink-500 transition hover:bg-brand-50 hover:text-brand-600"
                      :disabled="!chat.activeFriend"
                    >
                      快捷祝福
                    </button>
                  </template>
                  <div class="flex flex-col gap-1">
                    <button
                      v-for="phrase in QUICK_PHRASES"
                      :key="phrase"
                      type="button"
                      class="cursor-pointer rounded-lg px-2 py-1 text-left text-sm text-ink-700 transition hover:bg-brand-50"
                      @click="appendPhrase(phrase)"
                    >
                      {{ phrase }}
                    </button>
                  </div>
                </el-popover>
              </div>
            </div>
            <el-button type="primary" :disabled="!chat.activeFriend || !draft.trim()" @click="send">
              发送
            </el-button>
          </div>
        </div>
      </div>
    </section>

    <!-- 添加好友弹窗 -->
    <el-dialog v-model="addFriendVisible" title="添加好友" width="min(360px, 90vw)">
      <el-input
        v-model="newFriendName"
        placeholder="输入对方注册账号（手机号）"
        maxlength="11"
        @keyup.enter="confirmAddFriend"
      />
      <p class="mt-2 text-xs text-ink-400">只能添加已注册的账号，对方同意后即可开始聊天</p>
      <template #footer>
        <el-button @click="addFriendVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmAddFriend">发送申请</el-button>
      </template>
    </el-dialog>

    <!-- 好友资料卡 -->
    <el-dialog v-model="profileVisible" title="个人资料" width="min(400px, 92vw)">
      <div v-if="profileLoading" class="flex min-h-64 flex-col items-center justify-center gap-2">
        <span
          class="h-6 w-6 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600"
        ></span>
        <span class="text-xs text-ink-400">加载资料中...</span>
      </div>
      <template v-else-if="friendProfile">
        <div class="profile-banner relative h-28 overflow-hidden rounded-2xl">
          <span class="absolute -right-2 -bottom-7 select-none font-serif text-7xl text-white/10">
            友
          </span>
        </div>
        <div class="relative -mt-10 flex items-end gap-3 px-4">
          <el-avatar
            :size="72"
            :src="friendProfile.avatarUrl || undefined"
            :alt="friendProfile.name"
            class="shadow-lg ring-4 ring-white"
          >
            {{ friendProfile.name.slice(0, 1) }}
          </el-avatar>
          <div class="min-w-0 pb-1">
            <p class="truncate text-lg font-semibold text-ink-900">{{ friendProfile.name }}</p>
            <p class="mt-0.5 text-xs text-ink-400">账号 {{ maskedAccount }}</p>
          </div>
        </div>

        <p class="mt-3 px-1 text-sm leading-relaxed text-ink-600">
          {{ friendProfile.signature || '这个人很神秘，还没有留下签名。' }}
        </p>

        <div class="mt-5 grid grid-cols-3 gap-2">
          <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
            <span class="text-lg font-bold tabular-nums text-brand-600">{{ friendDays }}</span>
            <span class="mt-0.5 text-[10px] text-ink-400">好友天数</span>
          </div>
          <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
            <span class="text-lg font-bold tabular-nums text-brand-600">
              {{ friendProfile.wishCount }}
            </span>
            <span class="mt-0.5 text-[10px] text-ink-400">祝福</span>
          </div>
          <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
            <span class="text-lg font-bold tabular-nums text-brand-600">
              {{ friendProfile.photoCount }}
            </span>
            <span class="mt-0.5 text-[10px] text-ink-400">照片</span>
          </div>
        </div>

        <dl class="mt-4 space-y-2 rounded-xl bg-canvas px-4 py-3 text-xs">
          <div class="flex items-center justify-between gap-4">
            <dt class="text-ink-400">成为好友</dt>
            <dd class="text-ink-600">{{ formatProfileDate(friendProfile.friendSince) }}</dd>
          </div>
          <div class="flex items-center justify-between gap-4">
            <dt class="text-ink-400">加入时间</dt>
            <dd class="text-ink-600">{{ formatProfileDate(friendProfile.joinedAt) }}</dd>
          </div>
        </dl>
      </template>
      <template #footer>
        <el-button @click="profileVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- 好友申请处理 -->
    <el-dialog v-model="requestVisible" title="好友申请" width="min(420px, 92vw)">
      <ul v-if="incomingRequests.length" class="space-y-3">
        <li
          v-for="request in incomingRequests"
          :key="request.id"
          class="flex items-center gap-3 rounded-xl bg-gold-50/60 px-3 py-3"
        >
          <span
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-brand-500 to-gold-400 text-sm font-medium text-white"
          >
            {{ request.fromName.slice(0, 1) }}
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-ink-800">{{ request.fromName }}</p>
            <p class="text-xs text-ink-400">{{ formatRequestTime(request.time) }}</p>
          </div>
          <div class="flex shrink-0 gap-1">
            <el-button size="small" type="primary" @click="acceptRequest(request)">同意</el-button>
            <el-button size="small" @click="rejectRequest(request)">拒绝</el-button>
          </div>
        </li>
      </ul>
      <p v-else class="py-6 text-center text-sm text-ink-400">暂无好友申请</p>
    </el-dialog>
  </PageShell>
</template>

<style scoped>
/* 资料卡头图：品牌红到暖金的渐变，点缀两团柔光 */
.profile-banner {
  background:
    radial-gradient(circle at 18% 18%, rgba(255, 255, 255, 0.32), transparent 42%),
    radial-gradient(circle at 82% 8%, rgba(253, 230, 138, 0.55), transparent 46%),
    linear-gradient(135deg, #be123c, #e11d48 55%, #f59e0b);
}
</style>
