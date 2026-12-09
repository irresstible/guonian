<script setup lang="ts">
// computed：好友筛选/消息分组；nextTick：消息渲染后滚到底部；onUnmounted：清理轮询
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
// ElMessage：添加好友、发送失败的轻提示；ElMessageBox：删除好友前二次确认
import { ElMessage, ElMessageBox } from 'element-plus'
// 好友与聊天数据来自全局 store，聊天室独立使用，不与祝福关联
import { useChatStore } from '@/stores/chat'
import { useUserStore } from '@/stores/user'
import type { ChatMessage, ChatReplyPreview } from '@/types'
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
// 表情库：复用到聊天输入框
import EmojiPicker from '@/components/common/EmojiPicker.vue'
// @ 好友选择器
import FriendMentionPicker from '@/components/common/FriendMentionPicker.vue'
// 图片压缩：聊天图片上传前统一缩放，降低体积
import { compressImageToBlob } from '@/utils/image'
// 自绘线性图标（贴纸/置顶/免打扰/拍一拍）
import AppIcon from '@/components/common/AppIcon.vue'
// Element Plus 图标：搜索/更多/发图/短语/添加/回到最新/空状态
import {
  ArrowDown,
  ChatDotRound,
  ChatLineSquare,
  MagicStick,
  MoreFilled,
  Picture,
  Plus,
  Search,
} from '@element-plus/icons-vue'
// 移动端会话态同步给 TabBar：会话展开时隐藏底部导航
import { chatConversationOpen } from '@/composables/useChatUi'

const chat = useChatStore()
const user = useUserStore()
const route = useRoute()

// 聊天室高度：部分移动端内嵌浏览器不支持 100dvh，会让容器退化为内容高度，
// 输入框停在屏幕中间。改用可视视口高度，同时适配浏览器工具栏与软键盘。
const chatHeight = ref('calc(100vh - 3.5rem)')
// 顶栏高度 3.5rem：聊天室容器只占顶栏以下的剩余空间
const CHAT_HEADER_HEIGHT = 56
const syncChatHeight = () => {
  const height = window.visualViewport?.height ?? window.innerHeight
  if (height > 0) chatHeight.value = `${Math.max(0, Math.round(height - CHAT_HEADER_HEIGHT))}px`
}

// 聊天输入框
const draft = ref('')
// 每个好友保留未发送草稿，切换会话时自动恢复
const drafts = ref<Record<number, string>>({})
// 快捷祝福弹层与消息回应提交状态
const phraseVisible = ref(false)
const reactionBusy = ref(false)

// 好友资料卡：窄屏用弹窗，宽屏（xl+）用右侧资料栏
const profileVisible = ref(false)
const profileLoading = ref(false)
const friendProfile = ref<FriendProfileDto | null>(null)
let profileRequestId = 0
// 宽屏断点：与资料栏的 xl:flex 显示条件保持一致
const wideScreenQuery = window.matchMedia('(min-width: 1280px)')
const isWideScreen = ref(wideScreenQuery.matches)
const profileRailOpen = ref(false)
const syncWideScreen = (event: MediaQueryListEvent) => {
  isWideScreen.value = event.matches
  if (!event.matches) profileRailOpen.value = false
}

// 快捷祝福语：点一下追加到输入框
const QUICK_PHRASES = [
  '新年快乐！',
  '万事顺意，平安喜乐',
  '除夕快乐，一起吃饺子呀',
  '新的一年一起加油',
]
// 与后端保持一致的可回应表情
const REACTION_EMOJIS = ['❤️', '🎉', '👍', '🔥']
// 与后端保持一致的贴纸列表
const STICKERS = ['🎉', '🧧', '🎆', '❤️', '😂', '🥳', '🍻', '👍']
// 与后端一致的单图上限：2MB（上传前已压缩，这里兜底校验）
const MAX_CHAT_IMAGE_BYTES = 2 * 1024 * 1024

// 引用中的消息：发送后清空
const replyTarget = ref<ChatMessage | null>(null)
// 当前展开操作条的消息 id（移动端点击消息触发）
const activeMessageId = ref<number | null>(null)
// 图片发送：隐藏文件输入 + 发送中状态
const imageInputRef = ref<HTMLInputElement>()
const imageSending = ref(false)
// 贴纸面板
const stickerVisible = ref(false)
// 会话内搜索
const searchVisible = ref(false)
const searchKeyword = ref('')
const searchResults = ref<ChatMessage[]>([])
const searchLoading = ref(false)
// 定位消息后的短暂高亮
const highlightId = ref<number | null>(null)
let highlightTimer: number | undefined
// 拍一拍节流
let lastNudgeAt = 0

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

// 输入框组件实例：桌面端切换会话后自动聚焦
interface ComposerInput {
  focus: () => void
}
const composerRef = ref<ComposerInput | null>(null)
// 距底部较远时显示「回到最新」按钮
const showScrollFab = ref(false)

// 是否贴近消息区底部：贴底时新消息自动跟随，回看历史时不打断
const isNearBottom = () => {
  const el = messageListRef.value
  if (!el) return true
  return el.scrollHeight - el.scrollTop - el.clientHeight < 120
}

// 滚动时更新「回到最新」按钮的显隐
const onMessageScroll = () => {
  showScrollFab.value = !isNearBottom()
}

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

// 会话顺序：置顶优先，其次最近有新消息的排前面
const sortedFriends = computed(() =>
  [...filteredFriends.value].sort((a, b) => {
    const aPinned = a.pinned ? 1 : 0
    const bPinned = b.pinned ? 1 : 0
    if (aPinned !== bPinned) return bPinned - aPinned

    const aLast = chat.lastMessage(a.id)?.id ?? 0
    const bLast = chat.lastMessage(b.id)?.id ?? 0
    if (aLast !== bLast) return bLast - aLast
    return a.name.localeCompare(b.name, 'zh-CN')
  }),
)

// 会话列表预览：按消息类型与撤回状态展示占位文案
const messagePreview = (message: ChatMessage | null) => {
  if (!message) return '暂无消息'
  if (message.revoked) return '[消息已撤回]'
  if (message.kind === 'image') return '[图片]'
  return message.content
}

// 引用摘要：图片与撤回消息用占位文案
const replyPreviewText = (reply: ChatReplyPreview) => {
  if (reply.revoked) return '原消息已撤回'
  if (reply.kind === 'image') return '[图片]'
  return reply.content || '[消息]'
}

// 对方是否正在输入
const typingActive = computed(
  () => chat.typingPeerId !== null && chat.typingPeerId === chat.activeFriendId,
)

// 拍一拍提示文案
const nudgeText = computed(() => {
  if (!chat.nudge) return ''
  const mine = chat.nudge.fromId === user.serverUser?.id
  const name = chat.activeFriend?.name ?? '对方'
  return mine ? `你拍了拍 ${name}` : `${name} 拍了拍你`
})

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
  syncChatHeight()
  window.addEventListener('resize', syncChatHeight)
  window.addEventListener('orientationchange', syncChatHeight)
  window.visualViewport?.addEventListener('resize', syncChatHeight)

  const isDesktop = window.matchMedia('(min-width: 768px)').matches
  showChat.value = isDesktop
  await chat.load().catch(() => ElMessage.error('聊天数据加载失败，请稍后重试'))
  // 桌面端默认展示第一个会话：加载消息并标记已读；移动端等用户主动选择
  if (isDesktop && chat.activeFriendId) {
    captureUnreadPosition(chat.activeFriendId)
    await chat.selectFriend(chat.activeFriendId)
  }
  await loadRequests()
  // 通知跳转：好友申请直接打开申请弹窗，好友通过直接进入对应会话
  if (route.query.requests === '1') requestVisible.value = true
  const targetFriend = Number(route.query.friend)
  if (
    Number.isInteger(targetFriend) &&
    targetFriend > 0 &&
    chat.friends.some((friend) => friend.id === targetFriend)
  ) {
    await selectFriend(targetFriend)
  }
  scrollToBottom()
  syncTimer = window.setInterval(syncNow, 30000)
  document.addEventListener('visibilitychange', handleVisibility)
  wideScreenQuery.addEventListener('change', syncWideScreen)
  // 好友申请/好友关系变化：实时刷新申请列表
  stopRealtime = onRealtime((event) => {
    if (event.type === 'friend') loadRequests()
  })
})

// 会话开合同步给 TabBar：移动端会话展开时隐藏底部导航
watch(showChat, (open) => {
  chatConversationOpen.value = open
})

// 离开页面停止轮询与实时订阅
onUnmounted(() => {
  if (syncTimer) window.clearInterval(syncTimer)
  if (highlightTimer) window.clearTimeout(highlightTimer)
  stopRealtime?.()
  document.removeEventListener('visibilitychange', handleVisibility)
  wideScreenQuery.removeEventListener('change', syncWideScreen)
  window.removeEventListener('resize', syncChatHeight)
  window.removeEventListener('orientationchange', syncChatHeight)
  window.visualViewport?.removeEventListener('resize', syncChatHeight)
  chatConversationOpen.value = false
})

// 历史消息分页：加载更早消息时保持当前滚动位置
const loadingOlder = ref(false)
const loadOlder = async () => {
  const friendId = chat.activeFriendId
  const el = messageListRef.value
  if (!friendId || !el || loadingOlder.value) return

  loadingOlder.value = true
  const prevHeight = el.scrollHeight
  const prevTop = el.scrollTop
  try {
    await chat.loadOlder(friendId)
    await nextTick()
    el.scrollTop = el.scrollHeight - prevHeight + prevTop
  } catch {
    ElMessage.error('更早的消息加载失败，请稍后重试')
  } finally {
    loadingOlder.value = false
  }
}

// 切换会话：重置跟随标记并滚到底部；新消息仅在原本贴底时跟随，避免打断回看
let followNextBatch = true
watch(
  () => chat.activeFriendId,
  async (next, prev) => {
    if (next === prev) return
    followNextBatch = true
    showScrollFab.value = false
    await scrollToBottom()
  },
)
watch(
  () => chat.activeMessages.length,
  async (next, prev) => {
    if (next === prev) return
    // 加载更早消息会改变列表长度，此时由 loadOlder 自行恢复滚动位置
    if (loadingOlder.value) return
    if (followNextBatch || isNearBottom()) {
      followNextBatch = false
      await scrollToBottom()
    } else {
      showScrollFab.value = true
    }
  },
)

// 选择好友：打开会话并清掉这个好友的未读；桌面端顺带聚焦输入框
const selectFriend = async (id: number) => {
  captureUnreadPosition(id)
  await chat.selectFriend(id).catch(() => undefined)
  chat.markRead(id)
  showChat.value = true
  scrollToBottom()
  if (window.matchMedia('(min-width: 768px)').matches) composerRef.value?.focus()
}

// 好友资料卡：仅好友关系可读取，服务端会再次校验
const openFriendProfile = async () => {
  const friend = chat.activeFriend
  if (!friend) return

  const requestId = ++profileRequestId
  if (isWideScreen.value) profileRailOpen.value = true
  else profileVisible.value = true
  profileLoading.value = true
  friendProfile.value = null
  try {
    const { profile } = await fetchFriendProfile(friend.id)
    if (requestId === profileRequestId) friendProfile.value = profile
  } catch (error) {
    if (requestId === profileRequestId) {
      profileVisible.value = false
      profileRailOpen.value = false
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

// 切换会话时关闭资料卡与临时状态，避免串到上一个好友
watch(
  () => chat.activeFriendId,
  () => {
    profileVisible.value = false
    profileRailOpen.value = false
    replyTarget.value = null
    activeMessageId.value = null
    searchVisible.value = false
  },
)

// 进入会话前记录已读位置：进入后服务端会立刻标记已读，不能再用最新值计算分割线
const dividerReadMap = ref<Record<number, number>>({})
const captureUnreadPosition = (friendId: number) => {
  const lastRead = chat.friends.find((friend) => friend.id === friendId)?.lastReadId ?? 0
  dividerReadMap.value = { ...dividerReadMap.value, [friendId]: lastRead }
}

// 会话内未读分割线：定位最后已读之后第一条对方消息
const unreadDividerId = computed(() => {
  const friendId = chat.activeFriendId
  if (friendId === null) return null
  const lastRead = dividerReadMap.value[friendId]
  if (lastRead === undefined) return null
  return (
    chat.activeMessages.find(
      (message) => message.id > lastRead && !message.revoked && !chat.isMine(message),
    )?.id ?? null
  )
})

// 发送消息：Enter 发送，Shift+Enter 换行；带引用时一并提交
const send = async () => {
  const text = draft.value.trim()
  if (!text || !chat.activeFriend) return
  try {
    await chat.sendMessage({ content: text, replyToId: replyTarget.value?.id ?? null })
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '消息发送失败，请稍后重试')
    return
  }
  draft.value = ''
  replyTarget.value = null
  if (chat.activeFriendId !== null) delete drafts.value[chat.activeFriendId]
  scrollToBottom()
}

// 重试失败消息：沿用原 clientId，成功后由服务端消息替换本地气泡
const retry = async (message: ChatMessage) => {
  try {
    await chat.retryMessage(message)
    scrollToBottom()
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '重试失败，请稍后再试')
  }
}

// 发送贴纸
const sendSticker = async (sticker: string) => {
  if (!chat.activeFriend || imageSending.value) return
  stickerVisible.value = false
  try {
    await chat.sendMessage({ sticker, replyToId: replyTarget.value?.id ?? null })
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '贴纸发送失败，请稍后重试')
    return
  }
  replyTarget.value = null
  scrollToBottom()
}

// 选择图片：压缩后作为图片消息发送
const pickImage = () => imageInputRef.value?.click()

const handleImageChange = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !chat.activeFriend || imageSending.value) return

  imageSending.value = true
  try {
    const blob = await compressImageToBlob(file, { maxEdge: 1280, quality: 0.8 })
    if (blob.size > MAX_CHAT_IMAGE_BYTES) {
      ElMessage.error('图片压缩后仍超过 2MB，请换一张较小的图片')
      return
    }
    const image = new File([blob], 'chat.webp', { type: blob.type })
    await chat.sendMessage({
      image,
      content: draft.value.trim() || undefined,
      replyToId: replyTarget.value?.id ?? null,
    })
    draft.value = ''
    replyTarget.value = null
    if (chat.activeFriendId !== null) delete drafts.value[chat.activeFriendId]
    scrollToBottom()
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '图片发送失败，请稍后重试')
  } finally {
    imageSending.value = false
  }
}

// 引用某条消息
const startReply = (message: ChatMessage) => {
  if (message.revoked) return
  replyTarget.value = message
  activeMessageId.value = null
}

const cancelReply = () => {
  replyTarget.value = null
}

// 撤回：本人 2 分钟内的消息才显示按钮
const canRevoke = (message: ChatMessage) => {
  if (!chat.isMine(message) || message.revoked || !message.at) return false
  return Date.now() - message.at <= 2 * 60 * 1000
}

const revoke = async (message: ChatMessage) => {
  try {
    await ElMessageBox.confirm('确定撤回这条消息吗？撤回后双方都无法查看', '提示', {
      type: 'warning',
      confirmButtonText: '撤回',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await chat.revokeMessage(message.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '撤回失败，请稍后重试')
  }
}

// 消息正文按 @昵称 分段，命中部分高亮
const contentParts = (content: string) => {
  const parts: { text: string; mention: boolean }[] = []
  const regex = /@([^\s@，。！？、,.!?]+)/g
  let last = 0
  for (const match of content.matchAll(regex)) {
    const index = match.index ?? 0
    if (index > last) parts.push({ text: content.slice(last, index), mention: false })
    parts.push({ text: match[0], mention: true })
    last = index + match[0].length
  }
  if (last < content.length) parts.push({ text: content.slice(last), mention: false })
  return parts.length ? parts : [{ text: content, mention: false }]
}

// 被提及：收到的消息里包含自己的 id
const mentionedMe = (message: ChatMessage) =>
  !chat.isMine(message) && (message.mentions ?? []).includes(user.serverUser?.id ?? -1)

// 定位到某条消息并短暂高亮
const scrollToMessage = async (messageId: number) => {
  await nextTick()
  const el = messageListRef.value?.querySelector<HTMLElement>(`[data-mid="${messageId}"]`)
  if (!el) {
    ElMessage.info('这条消息不在最近记录中')
    return
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  highlightId.value = messageId
  if (highlightTimer) window.clearTimeout(highlightTimer)
  highlightTimer = window.setTimeout(() => {
    if (highlightId.value === messageId) highlightId.value = null
  }, 1600)
}

// 会话内搜索
const openSearch = () => {
  searchKeyword.value = ''
  searchResults.value = []
  searchVisible.value = true
}

const runSearch = async () => {
  const keyword = searchKeyword.value.trim()
  if (!keyword || !chat.activeFriendId) {
    searchResults.value = []
    return
  }
  searchLoading.value = true
  try {
    searchResults.value = await chat.search(keyword)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '搜索失败，请稍后重试')
  } finally {
    searchLoading.value = false
  }
}

const jumpToResult = async (message: ChatMessage) => {
  searchVisible.value = false
  activeMessageId.value = message.id
  await scrollToMessage(message.id)
}

// 拍一拍：2 秒内只触发一次
const nudgeActive = async () => {
  const now = Date.now()
  if (now - lastNudgeAt < 2000) return
  lastNudgeAt = now
  try {
    await chat.sendNudge()
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '拍一拍失败，请稍后重试')
    return
  }
  scrollToBottom()
}

// 置顶 / 免打扰 / 删除
const togglePinActive = async () => {
  const friend = chat.activeFriend
  if (!friend) return
  try {
    await chat.togglePin(friend.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
  }
}

const toggleMuteActive = async () => {
  const friend = chat.activeFriend
  if (!friend) return
  try {
    await chat.toggleMute(friend.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
  }
}

const onFriendCommand = (command: unknown) => {
  if (command === 'pin') togglePinActive()
  else if (command === 'mute') toggleMuteActive()
  else if (command === 'delete') removeActiveFriend()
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

// 消息回应：双方都能添加/取消；已撤回消息不可回应
const toggleReaction = async (message: ChatMessage, emoji: string) => {
  if (message.revoked) return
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
  <!-- 聊天室应用壳：占满视口剩余高度，三栏布局（会话栏 / 会话面板 / 宽屏资料栏），无页脚 -->
  <div class="flex min-h-0 bg-canvas" :style="{ height: chatHeight }">
    <!-- 会话栏 -->
    <aside
      class="flex w-full shrink-0 flex-col border-line bg-surface md:w-80 md:border-r"
      :class="showChat ? 'hidden md:flex' : 'flex border-b md:border-b-0'"
    >
      <div class="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <el-input
          v-model="friendKeyword"
          placeholder="搜索好友"
          clearable
          size="small"
          class="min-w-0 flex-1"
        />
        <button
          type="button"
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-700"
          title="添加好友"
          aria-label="添加好友"
          @click="openAddFriend"
        >
          <el-icon :size="16"><Plus /></el-icon>
        </button>
      </div>

      <!-- 好友申请：有待处理申请时显示数量角标 -->
      <button
        type="button"
        class="mx-3 mt-3 flex cursor-pointer items-center gap-3 rounded-xl bg-canvas px-3 py-2.5 text-left transition hover:bg-accent-soft/60"
        @click="requestVisible = true"
      >
        <span
          class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-sm font-medium text-ink-600"
        >
          新
          <span
            v-if="incomingRequests.length"
            class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-none text-white ring-2 ring-surface"
          >
            {{ incomingRequests.length > 99 ? '99+' : incomingRequests.length }}
          </span>
        </span>
        <span class="flex-1 text-sm text-ink-700">好友申请</span>
        <span class="shrink-0 text-[11px] text-ink-300">›</span>
      </button>

      <ul class="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-24 md:pb-2">
        <li v-for="friend in sortedFriends" :key="friend.id">
          <button
            type="button"
            class="session-item relative flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition"
            :class="
              friend.id === chat.activeFriendId ? 'is-active bg-accent-soft/70' : 'hover:bg-canvas'
            "
            @click="selectFriend(friend.id)"
          >
            <span
              class="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-sm font-medium text-ink-600"
            >
              {{ friend.name.slice(0, 1) }}
              <!-- 未读角标：免打扰会话只显示灰点 -->
              <span
                v-if="chat.unreadByFriend(friend.id) && !friend.muted"
                class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] leading-none text-white ring-2 ring-surface"
              >
                {{ chat.unreadByFriend(friend.id) > 99 ? '99+' : chat.unreadByFriend(friend.id) }}
              </span>
              <span
                v-else-if="chat.unreadByFriend(friend.id)"
                class="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-ink-300 ring-2 ring-surface"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center justify-between gap-2">
                <span class="flex min-w-0 items-center gap-1 text-sm font-medium text-ink-800">
                  <AppIcon
                    v-if="friend.pinned"
                    name="pin"
                    :size="12"
                    class="shrink-0 text-ink-300"
                  />
                  <span class="truncate">{{ friend.name }}</span>
                  <AppIcon
                    v-if="friend.muted"
                    name="bell-off"
                    :size="12"
                    class="shrink-0 text-ink-300"
                  />
                </span>
                <span class="shrink-0 text-[11px] text-ink-300">{{ listTime(friend.id) }}</span>
              </span>
              <span class="mt-0.5 flex items-center gap-1 text-xs text-ink-400">
                <span
                  v-if="chat.unreadByFriend(friend.id) && chat.lastMessageMentionsMe(friend.id)"
                  class="shrink-0 rounded-full bg-accent-soft px-1.5 text-[10px] leading-4 font-medium text-accent-strong"
                  >@我</span
                >
                <span class="min-w-0 truncate">
                  {{ messagePreview(chat.lastMessage(friend.id)) }}
                </span>
              </span>
            </span>
          </button>
        </li>

        <li v-if="!filteredFriends.length" class="px-4 py-10 text-center text-xs text-ink-400">
          {{ friendKeyword ? '没有匹配的好友' : '还没有好友，点右上角添加' }}
        </li>
      </ul>

      <p class="border-t border-line px-4 py-2.5 text-[11px] text-ink-400">
        消息仅你和好友可见 · 悄悄话放心说
      </p>
    </aside>

    <!-- 会话面板 -->
    <div class="flex min-w-0 flex-1 flex-col" :class="showChat ? 'flex' : 'hidden md:flex'">
      <!-- 会话头部：含返回、资料入口与会话操作 -->
      <div class="flex items-center gap-2 border-b border-line bg-surface px-3 py-2.5 md:px-4">
        <button
          type="button"
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-xl text-ink-500 transition hover:bg-canvas md:hidden"
          aria-label="返回会话列表"
          @click="showChat = false"
        >
          ‹
        </button>
        <button
          type="button"
          class="group flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-1.5 py-1 text-left transition hover:bg-canvas disabled:cursor-default disabled:hover:bg-transparent"
          :disabled="!chat.activeFriend"
          @click="openFriendProfile"
        >
          <span
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-sm font-medium text-ink-600"
          >
            {{ (chat.activeFriend?.name ?? '？').slice(0, 1) }}
          </span>
          <span class="min-w-0">
            <span
              class="block truncate text-sm font-semibold text-ink-800 group-hover:text-accent-strong"
            >
              {{ chat.activeFriend?.name ?? '选择一个好友' }}
            </span>
            <span
              v-if="typingActive"
              class="flex items-center gap-1 text-[11px] text-accent-strong"
            >
              对方正在输入
              <span class="typing-dot"></span>
              <span class="typing-dot"></span>
              <span class="typing-dot"></span>
            </span>
            <span v-else class="block truncate text-[11px] text-ink-400">
              {{ chat.activeFriend ? '消息仅你们可见 · 点击查看资料' : '从左侧选择好友开始聊天' }}
            </span>
          </span>
        </button>

        <!-- 会话操作：搜索 / 拍一拍 / 置顶免打扰 -->
        <div v-if="chat.activeFriend" class="flex shrink-0 items-center gap-1">
          <button
            type="button"
            class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-900"
            title="搜索聊天记录"
            aria-label="搜索聊天记录"
            @click="openSearch"
          >
            <el-icon :size="16"><Search /></el-icon>
          </button>
          <button
            type="button"
            class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-900"
            title="拍一拍"
            aria-label="拍一拍"
            @click="nudgeActive"
          >
            <AppIcon name="wave" :size="16" />
          </button>
          <el-dropdown trigger="click" @command="onFriendCommand">
            <button
              type="button"
              class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-900"
              title="更多操作"
              aria-label="更多操作"
            >
              <el-icon :size="16"><MoreFilled /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="pin">
                  {{ chat.activeFriend.pinned ? '取消置顶' : '置顶会话' }}
                </el-dropdown-item>
                <el-dropdown-item command="mute">
                  {{ chat.activeFriend.muted ? '取消免打扰' : '消息免打扰' }}
                </el-dropdown-item>
                <el-dropdown-item command="delete" divided>删除好友</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </div>

      <!-- 消息区：瓷灰底 + 日期胶囊 + 气泡流（min-h-0 防止内容把输入区挤出容器） -->
      <div class="relative min-h-0 min-w-0 flex-1">
        <div
          ref="messageListRef"
          class="h-full space-y-3 overflow-y-auto px-4 py-4"
          @scroll.passive="onMessageScroll"
        >
          <!-- 未选择好友 -->
          <div
            v-if="!chat.activeFriend"
            class="flex h-full flex-col items-center justify-center gap-3 text-center"
          >
            <span
              class="flex h-14 w-14 items-center justify-center rounded-full border border-line bg-surface text-ink-300"
            >
              <el-icon :size="24"><ChatDotRound /></el-icon>
            </span>
            <p class="text-sm text-ink-500">选择一个好友，开始聊天</p>
          </div>

          <template v-else>
            <!-- 空会话：快捷祝福一键填入 -->
            <div
              v-if="!chat.activeMessages.length"
              class="flex h-full flex-col items-center justify-center gap-3 pb-4 text-center"
            >
              <span
                class="flex h-14 w-14 items-center justify-center rounded-full border border-line bg-surface text-ink-300"
              >
                <el-icon :size="24"><ChatLineSquare /></el-icon>
              </span>
              <p class="text-sm text-ink-500">还没有消息，发个祝福开启对话吧</p>
              <div class="flex max-w-80 flex-wrap justify-center gap-2">
                <button
                  v-for="phrase in QUICK_PHRASES"
                  :key="phrase"
                  type="button"
                  class="cursor-pointer rounded-full bg-surface px-3 py-1.5 text-xs text-ink-600 ring-1 ring-line transition hover:bg-canvas hover:text-accent-strong hover:ring-accent/40"
                  @click="appendPhrase(phrase)"
                >
                  {{ phrase }}
                </button>
              </div>
            </div>

            <!-- 历史消息：有更早记录时显示入口，加载时保持当前位置 -->
            <div
              v-if="chat.activeFriend && chat.hasMore(chat.activeFriend.id)"
              class="flex justify-center pb-1"
            >
              <button
                type="button"
                class="cursor-pointer rounded-full bg-surface px-3 py-1 text-[11px] text-ink-500 ring-1 ring-line transition hover:bg-canvas hover:text-accent-strong disabled:cursor-default disabled:opacity-50"
                :disabled="loadingOlder"
                @click="loadOlder"
              >
                {{ loadingOlder ? '加载中…' : '加载更早消息' }}
              </button>
            </div>

            <template v-for="group in messageGroups" :key="group.date">
              <!-- 日期分隔胶囊 -->
              <div class="flex justify-center pt-1">
                <span
                  class="rounded-full border border-line bg-surface px-3 py-1 text-[11px] text-ink-400"
                >
                  {{ dateLabel(group.date) }}
                </span>
              </div>

              <template v-for="message in group.messages" :key="message.id">
                <!-- 未读分割线：只在该会话首次进入时出现 -->
                <div
                  v-if="message.id === unreadDividerId"
                  class="flex items-center gap-3 py-1 text-[11px] text-ink-400"
                >
                  <span class="h-px flex-1 bg-line"></span>
                  <span class="shrink-0 rounded-full bg-surface px-2 py-0.5 ring-1 ring-line">
                    以下是新消息
                  </span>
                  <span class="h-px flex-1 bg-line"></span>
                </div>

                <div
                  :data-mid="message.id"
                  class="group flex scroll-mt-4 items-start gap-2.5 rounded-2xl px-1 py-0.5 transition"
                  :class="[
                    chat.isMine(message) ? 'flex-row-reverse' : 'flex-row',
                    highlightId === message.id ? 'bg-accent-soft/50 ring-1 ring-accent/25' : '',
                  ]"
                  @click="activeMessageId = activeMessageId === message.id ? null : message.id"
                >
                  <el-avatar
                    :size="30"
                    :src="chat.isMine(message) ? user.profile.avatar || undefined : undefined"
                    :alt="chat.isMine(message) ? '我' : chat.activeFriend.name"
                    :class="chat.isMine(message) ? 'avatar-mine shrink-0' : 'avatar-peer shrink-0'"
                  >
                    {{ chat.isMine(message) ? myInitial : chat.activeFriend.name.slice(0, 1) }}
                  </el-avatar>
                  <div
                    class="max-w-3/4"
                    :class="chat.isMine(message) ? 'items-end text-right' : 'items-start'"
                  >
                    <!-- 快捷操作：悬停或点击消息时显示；已撤回与发送失败的消息不显示 -->
                    <div
                      v-if="!message.revoked && message.status !== 'failed'"
                      class="mb-1 flex flex-wrap items-center gap-0.5 transition-opacity"
                      :class="[
                        chat.isMine(message) ? 'justify-end' : 'justify-start',
                        activeMessageId === message.id
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100',
                      ]"
                    >
                      <div
                        class="flex items-center gap-0.5 rounded-full border border-line bg-surface px-1 py-0.5 shadow-sm"
                      >
                        <button
                          v-for="emoji in REACTION_EMOJIS"
                          :key="emoji"
                          type="button"
                          class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-sm leading-none transition hover:scale-110 hover:bg-canvas"
                          :title="`回应 ${emoji}`"
                          @click.stop="toggleReaction(message, emoji)"
                        >
                          {{ emoji }}
                        </button>
                        <span class="mx-0.5 h-3.5 w-px bg-line"></span>
                        <button
                          v-if="!message.revoked"
                          type="button"
                          class="cursor-pointer rounded-full px-1.5 text-[11px] leading-5 text-ink-500 transition hover:text-accent-strong"
                          @click.stop="startReply(message)"
                        >
                          回复
                        </button>
                        <button
                          v-if="canRevoke(message)"
                          type="button"
                          class="cursor-pointer rounded-full px-1.5 text-[11px] leading-5 text-ink-500 transition hover:text-accent-strong"
                          @click.stop="revoke(message)"
                        >
                          撤回
                        </button>
                      </div>
                    </div>

                    <!-- 已撤回：占位提示 -->
                    <div
                      v-if="message.revoked"
                      class="inline-block rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-ink-400"
                    >
                      <span class="italic">消息已撤回</span>
                    </div>

                    <!-- 贴纸：放大展示，双击回应；引用摘要放在表情上方 -->
                    <template v-else-if="message.kind === 'sticker'">
                      <button
                        v-if="message.replyTo"
                        type="button"
                        class="mb-1 block w-full cursor-pointer rounded-lg border-l-2 border-ink-300 bg-canvas px-2 py-1 text-left text-[11px] text-ink-500 transition hover:opacity-80"
                        @click.stop="scrollToMessage(message.replyTo.id)"
                      >
                        <span class="mr-1 font-medium">
                          {{
                            message.replyTo.senderId === user.serverUser?.id
                              ? '我'
                              : chat.activeFriend?.name
                          }}
                        </span>
                        <span class="line-clamp-2">{{ replyPreviewText(message.replyTo) }}</span>
                      </button>
                      <div
                        class="sticker-emoji text-5xl leading-none"
                        title="双击回应 ❤️"
                        @dblclick.stop="toggleReaction(message, '❤️')"
                      >
                        {{ message.content }}
                      </div>
                    </template>

                    <!-- 文本 / 图片气泡 -->
                    <div
                      v-else
                      class="rounded-2xl text-sm wrap-break-word whitespace-pre-wrap"
                      :class="[
                        chat.isMine(message)
                          ? 'rounded-br-md bg-ink-800 text-white'
                          : 'rounded-bl-md border border-line bg-surface text-ink-800',
                        message.kind === 'image' ? 'p-1.5' : 'px-3.5 py-2.5',
                        message.status === 'failed' ? 'ring-1 ring-rose-300' : '',
                      ]"
                      title="双击回应 ❤️"
                      @dblclick.stop="toggleReaction(message, '❤️')"
                    >
                      <!-- 引用摘要：点击定位到原消息 -->
                      <button
                        v-if="message.replyTo"
                        type="button"
                        class="mb-1.5 block w-full cursor-pointer rounded-lg border-l-2 px-2 py-1 text-left text-[11px] transition hover:opacity-80"
                        :class="
                          chat.isMine(message)
                            ? 'border-white/25 bg-white/10 text-white/85'
                            : 'border-ink-300 bg-canvas text-ink-500'
                        "
                        @click.stop="scrollToMessage(message.replyTo.id)"
                      >
                        <span class="mr-1 font-medium">
                          {{
                            message.replyTo.senderId === user.serverUser?.id
                              ? '我'
                              : chat.activeFriend?.name
                          }}
                        </span>
                        <span class="line-clamp-2">{{ replyPreviewText(message.replyTo) }}</span>
                      </button>

                      <!-- 图片消息：附带的文字说明显示在图片下方 -->
                      <template v-if="message.kind === 'image' && message.imageUrl">
                        <el-image
                          :src="message.imageUrl"
                          :preview-src-list="[message.imageUrl]"
                          fit="cover"
                          preview-teleported
                          class="max-h-60 max-w-60 rounded-xl"
                        />
                        <span
                          v-if="message.content"
                          class="block px-2 pt-1 text-left text-sm wrap-break-word whitespace-pre-wrap"
                        >
                          <span
                            v-for="(part, index) in contentParts(message.content)"
                            :key="index"
                            :class="
                              part.mention
                                ? chat.isMine(message)
                                  ? 'font-semibold text-red-200'
                                  : 'font-semibold text-accent-strong'
                                : ''
                            "
                            >{{ part.text }}</span
                          >
                        </span>
                      </template>
                      <!-- 文本消息：@ 昵称高亮 -->
                      <span v-else-if="message.kind === 'text'">
                        <span
                          v-for="(part, index) in contentParts(message.content)"
                          :key="index"
                          :class="
                            part.mention
                              ? chat.isMine(message)
                                ? 'font-semibold text-red-200'
                                : 'font-semibold text-accent-strong'
                              : ''
                          "
                          >{{ part.text }}</span
                        >
                      </span>
                      <span v-else class="text-xs opacity-70">[图片]</span>
                    </div>

                    <!-- 表情回应：点击已回应可取消；已撤回消息不再展示回应入口 -->
                    <div
                      v-if="!message.revoked"
                      class="mt-1 flex flex-wrap items-center gap-1"
                      :class="chat.isMine(message) ? 'justify-end' : 'justify-start'"
                    >
                      <button
                        v-for="reaction in message.reactions ?? []"
                        :key="reaction.emoji"
                        type="button"
                        class="reaction-chip flex cursor-pointer items-center gap-0.5 rounded-full border bg-surface px-2 py-0.5 text-[11px] transition"
                        :class="
                          reaction.mine
                            ? 'border-accent text-accent-strong'
                            : 'border-line text-ink-500'
                        "
                        :title="reaction.mine ? '取消回应' : '回应'"
                        @click.stop="toggleReaction(message, reaction.emoji)"
                      >
                        <span>{{ reaction.emoji }}</span>
                        <span v-if="reaction.count">{{ reaction.count }}</span>
                      </button>
                      <el-popover placement="top" trigger="click" :width="140">
                        <template #reference>
                          <button
                            type="button"
                            class="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-xs text-ink-400 transition hover:text-ink-700"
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

                    <!-- 时间 / @我 / 已读回执 -->
                    <div
                      class="mt-1 flex items-center gap-1.5 text-[11px] text-ink-400"
                      :class="chat.isMine(message) ? 'justify-end' : 'justify-start'"
                    >
                      <span
                        v-if="mentionedMe(message) && !message.revoked"
                        class="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent-strong"
                      >
                        @我
                      </span>
                      <button
                        v-if="message.status === 'failed'"
                        type="button"
                        class="cursor-pointer font-medium text-rose-500 hover:underline"
                        @click.stop="retry(message)"
                      >
                        发送失败，点击重试
                      </button>
                      <span>{{ message.time }}</span>
                      <template
                        v-if="
                          chat.isMine(message) && !message.revoked && message.status !== 'failed'
                        "
                      >
                        <span v-if="message.read" class="font-medium text-accent-strong">已读</span>
                        <span v-else class="text-ink-300">未读</span>
                      </template>
                    </div>
                  </div>
                </div>
              </template>
            </template>

            <!-- 正在输入气泡：跟随在消息流末尾 -->
            <div v-if="typingActive" class="flex items-end gap-2.5 px-1 pb-1">
              <span
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-xs font-medium text-ink-600"
              >
                {{ (chat.activeFriend?.name ?? '？').slice(0, 1) }}
              </span>
              <div
                class="flex items-center gap-1 rounded-2xl rounded-bl-md border border-line bg-surface px-4 py-3"
              >
                <span class="typing-dot"></span>
                <span class="typing-dot"></span>
                <span class="typing-dot"></span>
              </div>
            </div>
          </template>
        </div>

        <!-- 拍一拍气泡：纯前端动效，不落库 -->
        <div
          v-if="chat.nudge"
          class="nudge-bubble pointer-events-none absolute top-3 left-1/2 z-10 rounded-full bg-accent px-4 py-1.5 text-xs text-white shadow-lg"
        >
          {{ nudgeText }}
        </div>

        <!-- 回到最新：回看历史时出现 -->
        <button
          v-show="showScrollFab"
          type="button"
          class="absolute right-4 bottom-4 z-10 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-ink-500 shadow-lg transition hover:text-accent-strong hover:shadow-xl"
          title="回到最新消息"
          aria-label="回到最新消息"
          @click="scrollToBottom"
        >
          <el-icon :size="16"><ArrowDown /></el-icon>
        </button>
      </div>

      <!-- 输入区：实底底座，支持表情、@、图片、贴纸、引用与按好友保留草稿 -->
      <div class="border-t border-line bg-surface px-3 py-2.5 md:px-4">
        <!-- 引用预览 -->
        <div
          v-if="replyTarget"
          class="mb-2 flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-1.5 text-xs text-ink-600"
        >
          <span class="shrink-0 font-medium text-accent-strong">
            回复 {{ chat.isMine(replyTarget) ? '我' : chat.activeFriend?.name }}
          </span>
          <span class="min-w-0 flex-1 truncate">{{ messagePreview(replyTarget) }}</span>
          <button
            type="button"
            class="shrink-0 cursor-pointer px-1 text-ink-400 transition hover:text-ink-700"
            title="取消引用"
            @click="cancelReply"
          >
            ×
          </button>
        </div>

        <div
          class="composer-box rounded-xl border border-line bg-canvas p-1.5 transition focus-within:border-accent/40 focus-within:bg-surface"
        >
          <el-input
            ref="composerRef"
            v-model="draft"
            type="textarea"
            :autosize="{ minRows: 1, maxRows: 4 }"
            resize="none"
            maxlength="500"
            placeholder="说点什么… Enter 发送，Shift+Enter 换行"
            :disabled="!chat.activeFriend"
            @input="chat.notifyTyping()"
            @keydown.enter="handleEnter"
          />
          <div class="flex items-center gap-0.5 px-1 pt-1 pb-0.5">
            <input
              ref="imageInputRef"
              type="file"
              accept="image/*"
              class="hidden"
              @change="handleImageChange"
            />
            <EmojiPicker small @select="appendEmoji" />
            <FriendMentionPicker small @select="appendEmoji" />
            <button
              type="button"
              class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-900 disabled:cursor-not-allowed disabled:opacity-40"
              :disabled="!chat.activeFriend || imageSending"
              :title="imageSending ? '图片发送中…' : '发送图片'"
              aria-label="发送图片"
              @click="pickImage"
            >
              <el-icon :size="15"><Picture /></el-icon>
            </button>
            <el-popover
              v-model:visible="stickerVisible"
              placement="top-start"
              trigger="click"
              :width="240"
            >
              <template #reference>
                <button
                  type="button"
                  class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-900 disabled:cursor-not-allowed disabled:opacity-40"
                  :disabled="!chat.activeFriend"
                  title="发送贴纸"
                  aria-label="发送贴纸"
                >
                  <AppIcon name="sticker" :size="15" />
                </button>
              </template>
              <div class="grid grid-cols-4 gap-1">
                <button
                  v-for="sticker in STICKERS"
                  :key="sticker"
                  type="button"
                  class="cursor-pointer rounded-xl p-1.5 text-2xl transition hover:bg-canvas"
                  @click="sendSticker(sticker)"
                >
                  {{ sticker }}
                </button>
              </div>
            </el-popover>
            <el-popover
              v-model:visible="phraseVisible"
              placement="top-start"
              trigger="click"
              :width="220"
            >
              <template #reference>
                <button
                  type="button"
                  class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-900 disabled:cursor-not-allowed disabled:opacity-40"
                  :disabled="!chat.activeFriend"
                  title="快捷短语"
                  aria-label="快捷短语"
                >
                  <el-icon :size="15"><MagicStick /></el-icon>
                </button>
              </template>
              <div class="flex flex-col gap-1">
                <button
                  v-for="phrase in QUICK_PHRASES"
                  :key="phrase"
                  type="button"
                  class="cursor-pointer rounded-lg px-2 py-1.5 text-left text-sm text-ink-700 transition hover:bg-canvas"
                  @click="appendPhrase(phrase)"
                >
                  {{ phrase }}
                </button>
              </div>
            </el-popover>

            <span class="ml-auto hidden text-[11px] text-ink-300 md:block">
              Enter 发送 · Shift+Enter 换行
            </span>
            <el-button
              type="primary"
              round
              class="ml-1"
              :disabled="!chat.activeFriend || !draft.trim()"
              @click="send"
            >
              发送
            </el-button>
          </div>
        </div>
      </div>
    </div>

    <!-- 资料栏：宽屏用右栏展示好友资料，窄屏保留弹窗 -->
    <aside
      v-if="isWideScreen && profileRailOpen"
      class="hidden w-72 shrink-0 flex-col overflow-y-auto border-l border-line bg-surface xl:flex"
      aria-label="好友资料"
    >
      <div class="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span class="text-sm font-medium text-ink-700">好友资料</span>
        <button
          type="button"
          class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-ink-400 transition hover:bg-canvas hover:text-ink-700"
          aria-label="关闭资料栏"
          @click="profileRailOpen = false"
        >
          ×
        </button>
      </div>
      <div v-if="profileLoading" class="flex flex-1 flex-col items-center justify-center gap-2">
        <span class="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-accent"></span>
        <span class="text-xs text-ink-400">加载资料中...</span>
      </div>
      <div
        v-else-if="friendProfile"
        class="flex flex-1 flex-col items-center gap-4 px-5 py-6 text-center"
      >
        <el-avatar :size="64" :src="friendProfile.avatarUrl || undefined" :alt="friendProfile.name">
          {{ friendProfile.name.slice(0, 1) }}
        </el-avatar>
        <div>
          <p class="text-base font-semibold text-ink-900">{{ friendProfile.name }}</p>
          <p class="mt-0.5 text-xs text-ink-400">账号 {{ maskedAccount }}</p>
        </div>
        <p class="text-sm leading-relaxed text-ink-600">
          {{ friendProfile.signature || '这个人很神秘，还没有留下签名。' }}
        </p>
        <div class="grid w-full grid-cols-3 gap-2">
          <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
            <span class="text-lg font-bold text-accent-strong tabular-nums">{{ friendDays }}</span>
            <span class="mt-0.5 text-[10px] text-ink-400">好友天数</span>
          </div>
          <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
            <span class="text-lg font-bold text-accent-strong tabular-nums">
              {{ friendProfile.wishCount }}
            </span>
            <span class="mt-0.5 text-[10px] text-ink-400">祝福</span>
          </div>
          <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
            <span class="text-lg font-bold text-accent-strong tabular-nums">
              {{ friendProfile.photoCount }}
            </span>
            <span class="mt-0.5 text-[10px] text-ink-400">照片</span>
          </div>
        </div>
        <dl class="w-full space-y-2 rounded-xl bg-canvas px-4 py-3 text-left text-xs">
          <div class="flex items-center justify-between gap-4">
            <dt class="text-ink-400">成为好友</dt>
            <dd class="text-ink-600">{{ formatProfileDate(friendProfile.friendSince) }}</dd>
          </div>
          <div class="flex items-center justify-between gap-4">
            <dt class="text-ink-400">加入时间</dt>
            <dd class="text-ink-600">{{ formatProfileDate(friendProfile.joinedAt) }}</dd>
          </div>
        </dl>
      </div>
    </aside>
  </div>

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
      <span class="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-accent"></span>
      <span class="text-xs text-ink-400">加载资料中...</span>
    </div>
    <template v-else-if="friendProfile">
      <div class="h-20 rounded-xl bg-canvas"></div>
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
          <span class="text-lg font-bold text-accent-strong tabular-nums">{{ friendDays }}</span>
          <span class="mt-0.5 text-[10px] text-ink-400">好友天数</span>
        </div>
        <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
          <span class="text-lg font-bold text-accent-strong tabular-nums">
            {{ friendProfile.wishCount }}
          </span>
          <span class="mt-0.5 text-[10px] text-ink-400">祝福</span>
        </div>
        <div class="flex flex-col items-center rounded-xl bg-canvas px-1 py-2.5">
          <span class="text-lg font-bold text-accent-strong tabular-nums">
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
        class="flex items-center gap-3 rounded-xl bg-canvas px-3 py-3"
      >
        <span
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-sm font-medium text-ink-600"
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
  <!-- 会话内搜索 -->
  <el-dialog v-model="searchVisible" title="搜索聊天记录" width="min(480px, 92vw)">
    <el-input
      v-model="searchKeyword"
      placeholder="输入关键词，回车搜索"
      clearable
      @keyup.enter="runSearch"
    >
      <template #append>
        <el-button :loading="searchLoading" @click="runSearch">搜索</el-button>
      </template>
    </el-input>

    <div v-if="searchLoading" class="py-8 text-center text-xs text-ink-400">搜索中…</div>
    <ul v-else-if="searchResults.length" class="mt-3 max-h-80 space-y-2 overflow-y-auto">
      <li v-for="item in searchResults" :key="item.id">
        <button
          type="button"
          class="w-full cursor-pointer rounded-xl bg-canvas px-3 py-2 text-left transition hover:bg-accent-soft/50"
          @click="jumpToResult(item)"
        >
          <span class="text-[11px] text-ink-400">
            {{ item.date }} {{ item.time }} ·
            {{ chat.isMine(item) ? '我' : chat.activeFriend?.name }}
          </span>
          <p class="mt-0.5 line-clamp-2 text-sm text-ink-700">{{ item.content }}</p>
        </button>
      </li>
    </ul>
    <p v-else-if="searchKeyword.trim()" class="py-8 text-center text-xs text-ink-400">
      没有找到相关消息
    </p>
    <p v-else class="py-8 text-center text-xs text-ink-400">输入关键词搜索当前会话</p>
  </el-dialog>
</template>

<style scoped>
/* 置顶会话的左侧朱色强调条 */
.session-item.is-active::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 0;
  height: 1.75rem;
  width: 3px;
  transform: translateY(-50%);
  border-radius: 9999px;
  background: var(--color-accent);
}

/* 消息头像：el-avatar 自带无层样式会压过 Tailwind 工具类，改用覆盖变量与作用域样式 */
.avatar-peer {
  --el-avatar-bg-color: var(--color-canvas);
  color: var(--color-ink-500);
  box-shadow: inset 0 0 0 1px var(--color-line);
}

.avatar-mine {
  --el-avatar-bg-color: var(--color-surface);
  color: var(--color-ink-600);
  box-shadow: inset 0 0 0 1px var(--color-line);
}

/* 贴纸：轻投影让大表情浮起来 */
.sticker-emoji {
  filter: drop-shadow(0 6px 12px rgba(33, 31, 28, 0.18));
}

/* 正在输入的三个跳点 */
.typing-dot {
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 9999px;
  background: var(--color-ink-300);
  animation: typing-bounce 1.2s ease-in-out infinite;
}

.typing-dot:nth-child(2) {
  animation-delay: 0.15s;
}

.typing-dot:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typing-bounce {
  0%,
  60%,
  100% {
    transform: translateY(0);
    opacity: 0.5;
  }
  30% {
    transform: translateY(-4px);
    opacity: 1;
  }
}

/* 表情回应徽章出现时轻弹一下 */
.reaction-chip {
  animation: reaction-pop 0.25s ease-out;
}

@keyframes reaction-pop {
  0% {
    transform: scale(0.6);
    opacity: 0;
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
}

/* 输入底座：去掉 textarea 自带描边，聚焦态交给外层 ring */
.composer-box :deep(.el-textarea__inner) {
  background: transparent;
  box-shadow: none;
  padding: 8px 10px;
  font-size: 14px;
  line-height: 1.6;
}

/* 多行时用细滚动条，去掉 Windows 原生的上下箭头 */
.composer-box :deep(.el-textarea__inner::-webkit-scrollbar) {
  width: 6px;
}

.composer-box :deep(.el-textarea__inner::-webkit-scrollbar-thumb) {
  background: var(--color-line);
  border-radius: 9999px;
}

.composer-box :deep(.el-textarea__inner::-webkit-scrollbar-button) {
  display: none;
}

/* 拍一拍气泡：弹出后停留片刻再淡出 */
.nudge-bubble {
  animation: nudge-pop 2.4s ease-out forwards;
}

@keyframes nudge-pop {
  0% {
    opacity: 0;
    transform: translate(-50%, -10px) scale(0.85);
  }
  15% {
    opacity: 1;
    transform: translate(-50%, 0) scale(1);
  }
  75% {
    opacity: 1;
    transform: translate(-50%, 0) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -8px) scale(0.98);
  }
}
</style>
