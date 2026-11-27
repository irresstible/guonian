import { computed, ref, watch } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  deleteFriend,
  fetchChatOverview,
  fetchMessages,
  markChatRead,
  sendChatMessage,
} from '@/api/chat'
import type { FriendOverviewDto, MessageDto } from '@/api/chat'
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
    }
  }

  // 应用好友概览：好友、未读数、最后一条消息
  const applyOverview = (list: FriendOverviewDto[]) => {
    friends.value = list.map((item) => ({ id: item.id, name: item.name, account: item.account }))

    const nextUnread: Record<number, number> = {}
    const nextLast: Record<number, ChatMessage | null> = {}
    for (const item of list) {
      nextUnread[item.id] = item.unread
      nextLast[item.id] = item.lastMessage
        ? toChatMessage(item.lastMessage, item.account)
        : null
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

  // 拉取好友列表与未读概况
  const load = async (force = false) => {
    if (!user.isLoggedIn) {
      reset()
      return
    }
    if (loading.value || (loaded && !force)) return
    loading.value = true
    try {
      const { friends: list } = await fetchChatOverview()
      applyOverview(list)
      loaded = true
    } finally {
      loading.value = false
    }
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

  // 聊天页打开期间定时刷新：先更新好友概况，再按最后一条消息 id 增量拉取当前会话
  const refresh = async () => {
    if (!user.isLoggedIn || document.hidden) return
    await load(true)

    const friendId = activeFriendId.value
    if (!friendId || !messages.value[friendId]) return
    const friend = friends.value.find((item) => item.id === friendId)
    const current = messages.value[friendId]
    const since = current.reduce((max, item) => Math.max(max, item.id), 0)
    const { messages: list } = await fetchMessages(friendId, since)
    if (!list.length) return

    messages.value = {
      ...messages.value,
      [friendId]: [...current, ...list.map((item) => toChatMessage(item, friend?.account))],
    }
    await markRead(friendId)
  }

  // 切换账号 / 退出登录：清空并重新加载
  watch(
    () => user.account,
    (account) => {
      reset()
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

  // 未读总数：显示在导航的聊天室角标上
  const unreadCount = computed(() =>
    Object.values(unreadMap.value).reduce((sum, count) => sum + count, 0),
  )

  // 某个好友的最后一条消息：会话列表预览用
  const lastMessage = (friendId: number) => lastMessages.value[friendId] ?? null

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
    if (!messages.value[id]) {
      await loadMessages(id).catch(() => undefined)
    } else {
      await markRead(id)
    }
  }

  // 发送消息：成功后追加到当前会话
  const sendMessage = async (content: string) => {
    const friend = activeFriend.value
    if (!friend) return
    const text = content.trim()
    if (!text) return

    const { message } = await sendChatMessage(friend.id, text)
    const created = toChatMessage(message, friend.account)
    messages.value = {
      ...messages.value,
      [friend.id]: [...(messages.value[friend.id] ?? []), created],
    }
    lastMessages.value = { ...lastMessages.value, [friend.id]: created }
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

  return {
    friends,
    activeFriendId,
    messages,
    activeFriend,
    activeMessages,
    unreadCount,
    isMine,
    lastMessage,
    unreadByFriend,
    markRead,
    selectFriend,
    removeFriend,
    reload: load,
    refresh,
    load,
    sendMessage,
  }
})

// 热更新时复用现有 store 实例，避免会话与未读状态被重置
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useChatStore, import.meta.hot))
}
