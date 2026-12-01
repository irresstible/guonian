import { ref, watch } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import { fetchNotifications, markNotificationsRead } from '@/api/notifications'
import type { NotificationDto } from '@/api/notifications'
import { onRealtime } from '@/realtime'
import type { RealtimeEvent } from '@/realtime'
import { useUserStore } from '@/stores/user'

// 站内通知：服务端分页拉取，实时事件增量更新，未读数驱动顶栏铃铛
export const useNotificationStore = defineStore('notifications', () => {
  const user = useUserStore()

  const items = ref<NotificationDto[]>([])
  const unread = ref(0)
  const loading = ref(false)
  const loaded = ref(false)

  let loadPromise: Promise<void> | null = null

  const reset = () => {
    items.value = []
    unread.value = 0
    loaded.value = false
    loading.value = false
    loadPromise = null
  }

  // 首屏加载：失败静默，避免影响页面主体
  const load = (force = false): Promise<void> => {
    if (!user.isLoggedIn) {
      reset()
      return Promise.resolve()
    }
    if (loadPromise && !force) return loadPromise
    if (loaded.value && !force) return Promise.resolve()

    loading.value = true
    const account = user.account
    let request: Promise<void> | null = null
    request = (async () => {
      try {
        const data = await fetchNotifications()
        // 切换账号后忽略旧请求的返回
        if (user.account !== account) return
        items.value = data.notifications
        unread.value = data.unread
        loaded.value = true
      } finally {
        loading.value = false
        if (loadPromise === request) loadPromise = null
      }
    })()
    loadPromise = request
    return request
  }

  // 加载更早的通知
  const loadMore = async () => {
    const last = items.value[items.value.length - 1]
    if (!last) return
    try {
      const data = await fetchNotifications(last.id)
      const existing = new Set(items.value.map((item) => item.id))
      items.value = [...items.value, ...data.notifications.filter((item) => !existing.has(item.id))]
      unread.value = data.unread
    } catch {
      // 下拉分页失败保持当前列表，下次点击可重试
    }
  }

  const applyRead = (ids: number[], all: boolean) => {
    if (all) {
      items.value = items.value.map((item) => (item.read ? item : { ...item, read: true }))
      unread.value = 0
      return
    }
    const target = new Set(ids)
    let changed = 0
    items.value = items.value.map((item) => {
      if (!target.has(item.id) || item.read) return item
      changed += 1
      return { ...item, read: true }
    })
    unread.value = Math.max(0, unread.value - changed)
  }

  // 标记已读：先本地更新，再同步服务端
  const markRead = async (ids?: number[]) => {
    if (!user.isLoggedIn) return
    const all = !ids || ids.length === 0
    applyRead(ids ?? [], all)
    await markNotificationsRead(all ? { all: true } : { ids }).catch(() => undefined)
  }

  const handleRealtime = (event: RealtimeEvent) => {
    if (event.type !== 'notification' || !user.isLoggedIn) return
    const data = event.data as
      { notification?: NotificationDto; all?: boolean; ids?: number[] } | undefined

    if (event.action === 'created' && data?.notification) {
      const incoming = data.notification
      if (items.value.some((item) => item.id === incoming.id)) return
      items.value = [incoming, ...items.value]
      if (!incoming.read) unread.value += 1
      return
    }

    // 聚合更新：同一 id 替换并置顶，未读数不变（原本就是未读）
    if (event.action === 'updated' && data?.notification) {
      const incoming = data.notification
      const existing = items.value.find((item) => item.id === incoming.id)
      items.value = [incoming, ...items.value.filter((item) => item.id !== incoming.id)]
      if (!existing && !incoming.read) unread.value += 1
      return
    }

    if (event.action === 'read') {
      applyRead(data?.ids ?? [], data?.all === true)
    }
  }

  onRealtime(handleRealtime)

  // 切换账号时重置并重新加载
  let lastAccount: string | null = null
  watch(
    () => user.account,
    (account) => {
      const changed = lastAccount !== null && lastAccount !== account
      lastAccount = account
      reset()
      if (changed) load().catch(() => undefined)
      else if (account) load().catch(() => undefined)
    },
    { immediate: true },
  )

  return {
    items,
    unread,
    loading,
    loaded,
    load,
    loadMore,
    markRead,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useNotificationStore, import.meta.hot))
}
