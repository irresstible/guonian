import { ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  createReply,
  createWish,
  deleteReply,
  deleteWish,
  editWish,
  fetchWishes,
} from '@/api/wish'
import type { WishDto, WishReplyDto } from '@/api/wish'
import type { Wish, WishReply } from '@/types'

// 类型从 store 再导出，兼容原有 `import type { Wish } from '@/stores/wish'`
export type { Wish } from '@/types'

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
  author: dto.author ?? undefined,
  avatar: dto.avatarUrl ?? undefined,
})

const toWish = (dto: WishDto): Wish => ({
  id: dto.id,
  name: dto.name,
  content: dto.content,
  time: formatTime(dto.createdAt),
  owner: dto.owner ?? undefined,
  avatar: dto.avatarUrl ?? undefined,
  replies: (dto.replies ?? []).map(toReply),
})

// 许愿墙数据放全局 store，许愿墙页与用户中心共用同一份数据
export const useWishStore = defineStore('wish', () => {
  const wishes = ref<Wish[]>([])
  const loading = ref(false)
  let loaded = false

  // 拉取列表：首次进入或需要强制刷新时调用
  const load = async (force = false) => {
    if (loading.value || (loaded && !force)) return
    loading.value = true
    try {
      const { wishes: list } = await fetchWishes()
      wishes.value = list.map(toWish)
      loaded = true
    } finally {
      loading.value = false
    }
  }

  // 发布祝福：服务端按当前资料生成昵称/头像快照
  const addWish = async (content: string): Promise<Wish> => {
    const { wish } = await createWish(content)
    const created = toWish(wish)
    wishes.value.unshift(created)
    return created
  }

  // 编辑祝福：仅本人的数据能更新成功
  const updateWish = async (id: number, content: string): Promise<void> => {
    const { wish } = await editWish(id, content)
    const index = wishes.value.findIndex((item) => item.id === id)
    if (index !== -1) wishes.value[index] = toWish(wish)
  }

  // 删除祝福：接口成功后再从列表移除
  const removeWish = async (id: number): Promise<void> => {
    await deleteWish(id)
    wishes.value = wishes.value.filter((item) => item.id !== id)
  }

  // 回复祝福：回复追加到对应祝福下，与当前登录账号绑定
  const addReply = async (wishId: number, content: string): Promise<void> => {
    const { reply } = await createReply(wishId, content)
    const target = wishes.value.find((item) => item.id === wishId)
    if (target) target.replies = [...target.replies, toReply(reply)]
  }

  // 撤回回复：仅回复作者本人能撤回
  const removeReply = async (wishId: number, replyId: number): Promise<void> => {
    await deleteReply(wishId, replyId)
    const target = wishes.value.find((item) => item.id === wishId)
    if (target) target.replies = target.replies.filter((item) => item.id !== replyId)
  }

  return { wishes, loading, load, addWish, updateWish, removeWish, addReply, removeReply }
})

// 热更新时复用现有 store 实例，避免祝福列表被重置
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useWishStore, import.meta.hot))
}
