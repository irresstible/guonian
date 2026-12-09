import { ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  createReply,
  createWish,
  deleteReply,
  deleteWish,
  editWish,
  fetchMyWishes,
  fetchWishes,
  toggleWishReaction,
} from '@/api/wish'
import type { WishDto, WishReplyDto, WishSort } from '@/api/wish'
import { onRealtime } from '@/realtime'
import type { Wish, WishReply } from '@/types'

// 类型从 store 再导出，兼容原有 `import type { Wish } from '@/stores/wish'`
export type { Wish } from '@/types'

// 每页条数：祝福墙分页展示，3 列瀑布流每页 9 条更整齐
export const WISH_PAGE_SIZE = 9

// 服务端时间为 ISO 字符串，卡片上只展示日期
const formatTime = (iso: string): string => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('zh-CN')
}

const toReply = (dto: WishReplyDto): WishReply => ({
  id: dto.id,
  name: dto.name,
  content: dto.content,
  time: formatTime(dto.createdAt),
  parentId: dto.parentId ?? null,
  author: dto.author ?? undefined,
  avatar: dto.avatarUrl ?? undefined,
  image: dto.imageUrl ?? undefined,
})

const toWish = (dto: WishDto): Wish => ({
  id: dto.id,
  name: dto.name,
  content: dto.content,
  time: formatTime(dto.createdAt),
  owner: dto.owner ?? undefined,
  avatar: dto.avatarUrl ?? undefined,
  image: dto.imageUrl ?? undefined,
  isAnonymous: dto.isAnonymous,
  mine: dto.mine ?? false,
  reactionCounts: dto.reactionCounts ?? {},
  myReactions: dto.myReactions ?? [],
  replies: (dto.replies ?? []).map(toReply),
})

// 许愿墙数据放全局 store，许愿墙页与用户中心共用同一份数据
export const useWishStore = defineStore('wish', () => {
  // 公开列表：按页加载，支持最新/最热排序
  const wishes = ref<Wish[]>([])
  // 我发布的祝福：用户中心与「我的」页签使用，不受分页影响
  const myWishes = ref<Wish[]>([])
  const loading = ref(false)
  // 当前页码（从 1 开始）与祝福总数，供分页器使用
  const page = ref(1)
  const total = ref(0)
  const sort = ref<WishSort>('latest')
  let loaded = false
  let mineLoaded = false

  // 拉取指定页并替换列表；服务端未返回总数时按是否还有更多估算
  const fetchPage = async (target: number, fresh = false) => {
    const offset = (target - 1) * WISH_PAGE_SIZE
    const data = await fetchWishes({
      limit: WISH_PAGE_SIZE,
      offset,
      sort: sort.value,
      fresh,
    })
    wishes.value = data.wishes.map(toWish)
    total.value =
      typeof data.total === 'number'
        ? data.total
        : offset + data.wishes.length + (data.hasMore ? 1 : 0)
    page.value = target
  }

  // 重新拉取第一页：首次进入、切换排序、发布后刷新
  const reload = async () => {
    if (loading.value) return
    loading.value = true
    try {
      await fetchPage(1)
      loaded = true
    } finally {
      loading.value = false
    }
  }

  // 进入页面拉取首页；若此前停在其它页则回到第一页
  const load = async (force = false) => {
    if (loading.value) return
    if (!force && loaded && page.value === 1) return
    await reload()
  }

  // 切换到指定页
  const loadPage = async (target: number) => {
    if (loading.value || target === page.value || target < 1) return
    loading.value = true
    try {
      await fetchPage(target)
    } finally {
      loading.value = false
    }
  }

  // 切换排序：重新从第一页拉取
  const setSort = async (next: WishSort) => {
    if (sort.value === next) return
    sort.value = next
    await reload()
  }

  // 拉取我发布的祝福（登录后）
  const loadMine = async (force = false) => {
    if (mineLoaded && !force) return
    const { wishes: list } = await fetchMyWishes()
    myWishes.value = list.map(toWish)
    mineLoaded = true
  }

  // 发布祝福：服务端按当前资料生成昵称/头像快照，可附带动图或匿名发布
  const addWish = async (
    content: string,
    image?: File | null,
    anonymous = false,
  ): Promise<Wish> => {
    const { wish } = await createWish(content, image, anonymous)
    const created = toWish(wish)
    wishes.value.unshift(created)
    myWishes.value.unshift(created)
    total.value += 1
    return created
  }

  // 编辑祝福：仅本人的数据能更新成功
  const updateWish = async (id: number, content: string): Promise<void> => {
    const { wish } = await editWish(id, content)
    const next = toWish(wish)
    const index = wishes.value.findIndex((item) => item.id === id)
    if (index !== -1) wishes.value[index] = next
    const mineIndex = myWishes.value.findIndex((item) => item.id === id)
    if (mineIndex !== -1) myWishes.value[mineIndex] = next
  }

  // 删除祝福：接口成功后再从列表移除
  const removeWish = async (id: number): Promise<void> => {
    await deleteWish(id)
    const existed = wishes.value.some((item) => item.id === id)
    wishes.value = wishes.value.filter((item) => item.id !== id)
    myWishes.value = myWishes.value.filter((item) => item.id !== id)
    if (existed) total.value = Math.max(0, total.value - 1)
  }

  // 回复祝福：回复追加到对应祝福下，与当前登录账号绑定，可附带动图；parentId 指定挂在哪一楼下
  const addReply = async (
    wishId: number,
    content: string,
    image?: File | null,
    parentId?: number | null,
  ): Promise<void> => {
    const { reply } = await createReply(wishId, content, image, parentId)
    const next = toReply(reply)
    // 按 id 去重，避免重复提交或实时刷新造成同一楼层重复
    const append = (list: Wish[]) => {
      const target = list.find((item) => item.id === wishId)
      if (target && !target.replies.some((item) => item.id === next.id)) {
        target.replies = [...target.replies, next]
      }
    }
    append(wishes.value)
    append(myWishes.value)
  }

  // 撤回回复：仅回复作者本人能撤回；子回复随父楼层一并撤回（服务端级联删除）
  const removeReply = async (wishId: number, replyId: number): Promise<void> => {
    await deleteReply(wishId, replyId)
    const dropGone = (list: Wish[]) => {
      const target = list.find((item) => item.id === wishId)
      if (!target) return
      const gone = new Set<number>([replyId])
      // 本地同步级联：父楼层被撤回时其子回复也不再展示
      let grew = true
      while (grew) {
        grew = false
        for (const reply of target.replies) {
          if (reply.parentId && gone.has(reply.parentId) && !gone.has(reply.id)) {
            gone.add(reply.id)
            grew = true
          }
        }
      }
      target.replies = target.replies.filter((reply) => !gone.has(reply.id))
    }
    dropGone(wishes.value)
    dropGone(myWishes.value)
  }

  // 表情回应：服务端返回最新计数，本地同步已选状态
  const toggleReaction = async (wishId: number, reaction: string): Promise<void> => {
    const { reacted, counts } = await toggleWishReaction(wishId, reaction)
    const apply = (wish: Wish) => {
      wish.reactionCounts = counts
      const mine = new Set(wish.myReactions ?? [])
      if (reacted) mine.add(reaction)
      else mine.delete(reaction)
      wish.myReactions = [...mine]
    }
    const target = wishes.value.find((item) => item.id === wishId)
    if (target) apply(target)
    const mineTarget = myWishes.value.find((item) => item.id === wishId)
    if (mineTarget) apply(mineTarget)
  }

  // 实时刷新：他人发布/回复/回应后，保持当前排序与页码重拉；
  // 就地合并同 id 的对象并复用引用，避免整列表重新挂载造成画面跳动
  const syncFromRealtime = async () => {
    if (!loaded || loading.value) return
    loading.value = true
    try {
      const offset = (page.value - 1) * WISH_PAGE_SIZE
      const data = await fetchWishes({
        limit: WISH_PAGE_SIZE,
        offset,
        sort: sort.value,
        fresh: true,
      })
      const incoming = data.wishes.map(toWish)
      const byId = new Map(wishes.value.map((item) => [item.id, item]))
      wishes.value = incoming.map((item) => {
        const existing = byId.get(item.id)
        if (!existing) return item
        Object.assign(existing, item)
        return existing
      })
      total.value =
        typeof data.total === 'number'
          ? data.total
          : offset + incoming.length + (data.hasMore ? 1 : 0)
    } finally {
      loading.value = false
    }
  }

  let realtimeTimer: number | undefined
  onRealtime((event) => {
    if (event.type !== 'wish' && event.type !== 'sync') return
    // 连续事件合并为一次刷新，避免发布高峰频繁请求
    window.clearTimeout(realtimeTimer)
    realtimeTimer = window.setTimeout(() => {
      syncFromRealtime().catch(() => undefined)
    }, 400)
  })

  return {
    wishes,
    myWishes,
    loading,
    page,
    total,
    sort,
    load,
    loadPage,
    setSort,
    loadMine,
    addWish,
    updateWish,
    removeWish,
    addReply,
    removeReply,
    toggleReaction,
  }
})

// 热更新时复用现有 store 实例，避免祝福列表被重置
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useWishStore, import.meta.hot))
}
