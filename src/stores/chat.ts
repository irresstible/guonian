import { computed, ref, watch } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  deleteFriend,
  fetchChatOverview,
  fetchMessages,
  markChatRead,
  nudgeFriend,
  revokeMessage as revokeMessageApi,
  searchMessages as searchMessagesApi,
  sendChatMessage,
  sendTyping,
  toggleFriendMute,
  toggleFriendPin,
  toggleMessageReaction,
} from '@/api/chat'
import type { ChatReactionDto, FriendOverviewDto, MessageDto, SendMessagePayload } from '@/api/chat'
import { onRealtime, restartRealtime } from '@/realtime'
import type { RealtimeEvent } from '@/realtime'
import { useUserStore } from '@/stores/user'
import type { ChatMessage, Friend } from '@/types'

// 类型从 store 再导出，兼容原有引用方式
export type { ChatMessage, Friend } from '@/types'

// 本地日期键（YYYY-MM-DD），用于会话里的日期分隔线
const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`

// 好友与聊天数据来自服务端；切换账号时整体重载
export const useChatStore = defineStore('chat', () => {
  const user = useUserStore()

  const friends = ref<Friend[]>([])
  // 每个好友的未读条数，由服务端按已读进度计算
  const unreadMap = ref<Record<number, number>>({})
  // 每个会话的最后一条消息，用于列表预览与排序
  const lastMessages = ref<Record<number, ChatMessage | null>>({})
  // 当前正在聊天的好友 id，null 表示未选中
  const activeFriendId = ref<number | null>(null)
  // 按好友 id 分组存放消息
  const messages = ref<Record<number, ChatMessage[]>>({})

  const loading = ref(false)
  let loaded = false

  // 正在输入 / 拍一拍：瞬时状态，不落库
  const typingPeerId = ref<number | null>(null)
  const nudge = ref<{ fromId: number; key: number } | null>(null)
  let typingTimer: number | undefined
  let nudgeTimer: number | undefined
  let lastTypingSentAt = 0

  // 服务端消息转前端结构：时间按浏览器本地时区展示
  const toChatMessage = (dto: MessageDto, friendAccount?: string): ChatMessage => {
    const date = new Date(dto.createdAt)
    const valid = !Number.isNaN(date.getTime())
    const mine = dto.senderId === (user.serverUser?.id ?? -1)
    return {
      id: dto.id,
      from: mine ? 'me' : 'friend',
      author: mine ? user.account || undefined : friendAccount,
      content: dto.content,
      time: valid
        ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        : dto.createdAt,
      date: valid ? dayKey(date) : undefined,
      at: valid ? date.getTime() : undefined,
      reactions: (dto.reactions ?? []).map((item) => ({ ...item })),
      kind: dto.kind ?? 'text',
      imageUrl: dto.imageUrl ?? null,
      revoked: Boolean(dto.revoked),
      replyTo: dto.replyTo ?? null,
      mentions: dto.mentions ?? [],
      read: dto.read,
    }
  }

  // 应用好友概览：好友、未读数、最后一条消息
  const applyOverview = (list: FriendOverviewDto[]) => {
    friends.value = list.map((item) => ({
      id: item.id,
      name: item.name,
      account: item.account,
      pinned: Boolean(item.pinned),
      muted: Boolean(item.muted),
    }))

    const nextUnread: Record<number, number> = {}
    const nextLast: Record<number, ChatMessage | null> = {}
    for (const item of list) {
      nextUnread[item.id] = item.unread
      nextLast[item.id] = item.lastMessage ? toChatMessage(item.lastMessage, item.account) : null
    }
    unreadMap.value = nextUnread
    lastMessages.value = nextLast

    if (!friends.value.some((friend) => friend.id === activeFriendId.value)) {
      activeFriendId.value = friends.value[0]?.id ?? null
    }
  }

  const reset = () => {
    friends.value = []
    unreadMap.value = {}
    lastMessages.value = {}
    messages.value = {}
    activeFriendId.value = null
    loaded = false
  }

  // 拉取好友列表与未读概况：并发调用共享同一份加载 Promise，
  // 避免调用方 await 到一个仍在飞行中的请求后拿不到数据
  let loadPromise: Promise<void> | null = null
  const load = (force = false): Promise<void> => {
    if (!user.isLoggedIn) {
      reset()
      return Promise.resolve()
    }
    if (loadPromise && !force) return loadPromise
    if (loaded && !force) return Promise.resolve()
    loading.value = true
    let request: Promise<void> | null = null
    request = (async () => {
      try {
        const { friends: list } = await fetchChatOverview()
        applyOverview(list)
        loaded = true
      } finally {
        loading.value = false
        if (loadPromise === request) loadPromise = null
      }
    })()
    loadPromise = request
    return request
  }

  // 拉取某个会话的消息并标记已读
  const loadMessages = async (friendId: number) => {
    const friend = friends.value.find((item) => item.id === friendId)
    const { messages: list } = await fetchMessages(friendId)
    messages.value = {
      ...messages.value,
      [friendId]: list.map((item) => toChatMessage(item, friend?.account)),
    }
    await markRead(friendId)
  }

  // 聊天页打开期间定时刷新：更新好友概况并重拉当前会话
  // 重拉而非增量，是为了同步对方对历史消息新增/取消的表情回应
  const refresh = async () => {
    if (!user.isLoggedIn || document.hidden) return
    await load(true)

    const friendId = activeFriendId.value
    if (!friendId || !messages.value[friendId]) return
    const friend = friends.value.find((item) => item.id === friendId)
    const { messages: list } = await fetchMessages(friendId)

    messages.value = {
      ...messages.value,
      [friendId]: list.map((item) => toChatMessage(item, friend?.account)),
    }
    await markRead(friendId)
  }

  // 切换账号 / 退出登录：清空并重新加载；登录态变化后重连实时通道以携带新身份
  let lastAccount: string | null = null
  watch(
    () => user.account,
    (account) => {
      const changed = lastAccount !== null && lastAccount !== account
      lastAccount = account
      reset()
      if (changed) restartRealtime()
      if (account) load().catch(() => undefined)
    },
    { immediate: true },
  )

  // 当前选中的好友对象
  const activeFriend = computed(
    () => friends.value.find((friend) => friend.id === activeFriendId.value) ?? null,
  )

  // 当前会话的消息列表
  const activeMessages = computed(() =>
    activeFriendId.value ? (messages.value[activeFriendId.value] ?? []) : [],
  )

  // 消息是否由当前账号发出
  const isMine = (message: ChatMessage) =>
    message.author ? message.author === user.account : message.from === 'me'

  const unreadByFriend = (friendId: number) => unreadMap.value[friendId] ?? 0

  // 未读总数：显示在导航的聊天室角标上；免打扰会话不计入
  const unreadCount = computed(() => {
    const muted = new Set(friends.value.filter((friend) => friend.muted).map((friend) => friend.id))
    return Object.entries(unreadMap.value).reduce((sum, [id, count]) => {
      return muted.has(Number(id)) ? sum : sum + count
    }, 0)
  })

  // 某个好友的最后一条消息：会话列表预览用
  const lastMessage = (friendId: number) => lastMessages.value[friendId] ?? null

  // 会话列表被 @ 提示：最后一条未读消息提及我
  const lastMessageMentionsMe = (friendId: number) => {
    const message = lastMessages.value[friendId]
    if (!message || message.revoked) return false
    const myId = user.serverUser?.id
    return myId !== undefined && (message.mentions ?? []).includes(myId)
  }

  // 打开会话后把该好友的消息标记为已读
  const markRead = async (friendId: number) => {
    if (!user.isLoggedIn) return
    const list = messages.value[friendId] ?? []
    const maxId = list.reduce((max, item) => Math.max(max, item.id), 0)
    if (unreadMap.value[friendId]) {
      unreadMap.value = { ...unreadMap.value, [friendId]: 0 }
    }
    if (maxId > 0) {
      await markChatRead(friendId, maxId).catch(() => undefined)
    }
  }

  // 切换聊天对象：未加载过则先拉取消息
  const selectFriend = async (id: number) => {
    activeFriendId.value = id
    // 切走后不再显示上一个会话的输入状态
    typingPeerId.value = null
    if (!messages.value[id]) {
      await loadMessages(id).catch(() => undefined)
    } else {
      await markRead(id)
    }
  }

  // 发送消息：支持文本、图片、贴纸与引用，成功后追加到当前会话
  const sendMessage = async (payload: SendMessagePayload | string) => {
    const friend = activeFriend.value
    if (!friend) return
    const input: SendMessagePayload = typeof payload === 'string' ? { content: payload } : payload

    const hasContent = Boolean((input.content ?? '').trim())
    if (!input.image && !input.sticker && !hasContent) return

    const { message } = await sendChatMessage(friend.id, input)
    const created = toChatMessage(message, friend.account)
    messages.value = {
      ...messages.value,
      [friend.id]: [...(messages.value[friend.id] ?? []), created],
    }
    lastMessages.value = { ...lastMessages.value, [friend.id]: created }
  }

  // 撤回消息：服务端校验本人与时限，成功后本地立即标记
  const revokeMessage = async (messageId: number) => {
    await revokeMessageApi(messageId)
    applyRevoked(messageId)
  }

  // 本地标记撤回：清空内容、图片与回应
  const applyRevoked = (messageId: number) => {
    for (const [friendId, list] of Object.entries(messages.value)) {
      if (!list.some((item) => item.id === messageId)) continue
      messages.value = {
        ...messages.value,
        [Number(friendId)]: list.map((item) =>
          item.id === messageId
            ? { ...item, revoked: true, content: '', imageUrl: null, reactions: [] }
            : item,
        ),
      }
      break
    }
    for (const [friendId, message] of Object.entries(lastMessages.value)) {
      if (message?.id !== messageId) continue
      lastMessages.value = {
        ...lastMessages.value,
        [Number(friendId)]: { ...message, revoked: true, content: '', imageUrl: null },
      }
    }
  }

  // 对方已读：把我在该会话里已发出的消息标记为已读
  const applyRead = (readerId: number, lastReadMessageId: number) => {
    const list = messages.value[readerId]
    if (!list) return
    messages.value = {
      ...messages.value,
      [readerId]: list.map((item) =>
        item.from === 'me' && item.id <= lastReadMessageId ? { ...item, read: true } : item,
      ),
    }
  }

  // 正在输入：前端节流，避免每个按键都发请求
  const notifyTyping = () => {
    const friendId = activeFriendId.value
    if (!friendId || !user.isLoggedIn) return
    const now = Date.now()
    if (now - lastTypingSentAt < 1500) return
    lastTypingSentAt = now
    sendTyping(friendId).catch(() => undefined)
  }

  // 收到对方输入事件：3 秒后自动消失
  const showTyping = (peerId: number) => {
    typingPeerId.value = peerId
    if (typingTimer) window.clearTimeout(typingTimer)
    typingTimer = window.setTimeout(() => {
      if (typingPeerId.value === peerId) typingPeerId.value = null
    }, 3000)
  }

  // 拍一拍：气泡动效 + 震动，不落库
  const triggerNudge = (fromId: number) => {
    const key = Date.now()
    nudge.value = { fromId, key }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(60)
    }
    if (nudgeTimer) window.clearTimeout(nudgeTimer)
    nudgeTimer = window.setTimeout(() => {
      if (nudge.value?.key === key) nudge.value = null
    }, 2500)
  }

  const sendNudge = async () => {
    const friend = activeFriend.value
    if (!friend) return
    await nudgeFriend(friend.id)
    triggerNudge(user.serverUser?.id ?? -1)
  }

  // 会话置顶 / 免打扰：服务端持久化本人设置
  const togglePin = async (friendId: number) => {
    const { pinned } = await toggleFriendPin(friendId)
    friends.value = friends.value.map((friend) =>
      friend.id === friendId ? { ...friend, pinned } : friend,
    )
  }

  const toggleMute = async (friendId: number) => {
    const { muted } = await toggleFriendMute(friendId)
    friends.value = friends.value.map((friend) =>
      friend.id === friendId ? { ...friend, muted } : friend,
    )
  }

  // 会话内搜索：把服务端结果转成前端消息结构
  const search = async (keyword: string): Promise<ChatMessage[]> => {
    const friendId = activeFriendId.value
    if (!friendId) return []
    const friend = activeFriend.value
    const { messages: list } = await searchMessagesApi(friendId, keyword)
    return list.map((item) => toChatMessage(item, friend?.account))
  }

  // 消息回应：服务端返回最新汇总，就地更新对应消息
  const toggleReaction = async (messageId: number, emoji: string): Promise<void> => {
    const friendId = activeFriendId.value
    if (!friendId) return
    const { reactions } = await toggleMessageReaction(messageId, emoji)
    const list = messages.value[friendId] ?? []
    messages.value = {
      ...messages.value,
      [friendId]: list.map((item) => (item.id === messageId ? { ...item, reactions } : item)),
    }
  }

  // 删除好友：服务端双向解除关系并清理消息，成功后更新本地状态
  const removeFriend = async (friendId: number) => {
    await deleteFriend(friendId)
    friends.value = friends.value.filter((friend) => friend.id !== friendId)

    const nextMessages = { ...messages.value }
    delete nextMessages[friendId]
    messages.value = nextMessages

    const nextUnread = { ...unreadMap.value }
    delete nextUnread[friendId]
    unreadMap.value = nextUnread

    const nextLast = { ...lastMessages.value }
    delete nextLast[friendId]
    lastMessages.value = nextLast

    if (activeFriendId.value === friendId) {
      activeFriendId.value = friends.value[0]?.id ?? null
    }
  }

  // 实时事件：新消息、表情回应与好友关系变化直接更新本地状态
  const handleRealtime = async (event: RealtimeEvent) => {
    if (!user.isLoggedIn) return
    const myId = user.serverUser?.id
    if (!myId) return

    // 重连成功后补齐断线期间漏掉的消息与未读
    if (event.type === 'sync') {
      await refresh().catch(() => undefined)
      return
    }

    if (event.type === 'friend') {
      await load(true).catch(() => undefined)
      return
    }

    if (event.type !== 'chat') return
    const data = event.data as
      | {
          message?: MessageDto
          messageId?: number
          reactions?: Record<string, ChatReactionDto[]>
          readerId?: number
          lastReadMessageId?: number
          fromId?: number
        }
      | undefined

    // 撤回：本地清空消息内容与图片
    if (event.action === 'revoked' && data?.messageId) {
      applyRevoked(data.messageId)
      return
    }

    // 已读回执：对方读到了哪条消息
    if (event.action === 'read' && data?.readerId && typeof data.lastReadMessageId === 'number') {
      if (data.readerId !== myId) applyRead(data.readerId, data.lastReadMessageId)
      return
    }

    // 正在输入：不落库，只更新瞬时状态
    if (event.action === 'typing' && data?.fromId) {
      if (data.fromId !== myId) showTyping(data.fromId)
      return
    }

    // 拍一拍：气泡动效 + 震动
    if (event.action === 'nudge' && data?.fromId) {
      if (data.fromId !== myId) triggerNudge(data.fromId)
      return
    }

    // 新消息：追加到已加载的会话，并同步预览、未读与已读进度
    if (event.action === 'created' && data?.message) {
      const dto = data.message
      if (dto.senderId !== myId && dto.receiverId !== myId) return
      const peerId = dto.senderId === myId ? dto.receiverId : dto.senderId
      const peer = friends.value.find((friend) => friend.id === peerId)
      const created = toChatMessage(dto, peer?.account)

      // 收到对方消息后，输入状态立即消失
      if (dto.senderId !== myId && typingPeerId.value === peerId) typingPeerId.value = null

      const list = messages.value[peerId]
      if (list && !list.some((item) => item.id === created.id)) {
        messages.value = { ...messages.value, [peerId]: [...list, created] }
      }
      lastMessages.value = { ...lastMessages.value, [peerId]: created }

      // 好友列表里还没有这个人（刚成为好友）：整体刷新
      if (!peer) {
        await load(true).catch(() => undefined)
        return
      }
      if (dto.senderId !== myId && activeFriendId.value === peerId && !document.hidden) {
        await markRead(peerId).catch(() => undefined)
      } else if (dto.senderId !== myId) {
        unreadMap.value = {
          ...unreadMap.value,
          [peerId]: (unreadMap.value[peerId] ?? 0) + 1,
        }
      }
      return
    }

    // 表情回应：服务端按接收者分别算好 mine 标记，直接覆盖对应消息
    const incoming = data?.reactions?.[String(myId)]
    if (event.action === 'updated' && data?.messageId && incoming) {
      const messageId = data.messageId
      const reactions = incoming.map((item) => ({ ...item }))
      for (const [friendId, list] of Object.entries(messages.value)) {
        if (!list.some((item) => item.id === messageId)) continue
        messages.value = {
          ...messages.value,
          [Number(friendId)]: list.map((item) =>
            item.id === messageId ? { ...item, reactions } : item,
          ),
        }
        break
      }
    }
  }

  onRealtime((event) => {
    handleRealtime(event).catch(() => undefined)
  })

  return {
    friends,
    activeFriendId,
    messages,
    activeFriend,
    activeMessages,
    unreadCount,
    typingPeerId,
    nudge,
    isMine,
    lastMessage,
    lastMessageMentionsMe,
    unreadByFriend,
    markRead,
    selectFriend,
    removeFriend,
    reload: load,
    refresh,
    load,
    sendMessage,
    revokeMessage,
    notifyTyping,
    sendNudge,
    togglePin,
    toggleMute,
    search,
    toggleReaction,
  }
})

// 热更新时复用现有 store 实例，避免会话与未读状态被重置
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useChatStore, import.meta.hot))
}
