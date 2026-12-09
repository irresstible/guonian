import { ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  createPhotoComment,
  deletePhoto,
  deletePhotoComment,
  editPhotoDescription,
  fetchMyPhotos,
  fetchPhoto,
  fetchPhotos,
  togglePhotoLike,
  uploadPhotoWithProgress,
} from '@/api/album'
import { hasLegacyAlbum, migrateLegacyAlbum } from '@/utils/albumMigration'
import type { MigrationResult } from '@/utils/albumMigration'
import type { PhotoCommentDto, PhotoDto } from '@/api/album'
import { onRealtime } from '@/realtime'
import { useUserStore } from '@/stores/user'
import type { AlbumPhoto, PhotoComment } from '@/types'

// 类型从 store 再导出，兼容原有引用方式
export type { AlbumPhoto } from '@/types'

// 服务端时间转展示日期
const formatTime = (iso: string): string => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('zh-CN')
}

const toComment = (dto: PhotoCommentDto): PhotoComment => ({
  id: dto.id,
  name: dto.name,
  content: dto.content,
  time: formatTime(dto.createdAt),
  author: dto.author ?? undefined,
  avatar: dto.avatarUrl ?? undefined,
})

const toPhoto = (dto: PhotoDto): AlbumPhoto => ({
  id: dto.id,
  url: dto.url,
  thumbUrl: dto.thumbUrl ?? dto.url,
  description: dto.description,
  createdAt: formatTime(dto.createdAt),
  owner: dto.owner ?? undefined,
  likeCount: dto.likeCount ?? 0,
  liked: dto.liked ?? false,
  comments: (dto.comments ?? []).map(toComment),
})

// 相册数据放全局 store，页面与用户中心共用
export const useAlbumStore = defineStore('album', () => {
  const user = useUserStore()

  const photos = ref<AlbumPhoto[]>([])
  // 用户中心「我的相册」：独立加载，避免公共相册分页后只显示已加载的部分
  const myPhotos = ref<AlbumPhoto[]>([])
  const loading = ref(false)
  const loadingMore = ref(false)
  const hasMore = ref(false)
  const total = ref(0)
  const cursor = ref<number | null>(null)
  let loaded = false
  let mineLoaded = false

  // 拉取第一页照片：游客也会调用
  const load = async (force = false) => {
    if (loading.value || (loaded && !force)) return
    loading.value = true
    try {
      const { photos: list, hasMore: more, total: count, nextCursor } = await fetchPhotos()
      photos.value = list.map(toPhoto)
      hasMore.value = more
      total.value = count
      cursor.value = nextCursor
      loaded = true
    } finally {
      loading.value = false
    }
  }

  // 加载下一页：按上一页最后一张照片 id 作为游标
  const loadMore = async () => {
    if (!hasMore.value || loadingMore.value || !cursor.value) return
    loadingMore.value = true
    try {
      const data = await fetchPhotos({ before: cursor.value })
      const existing = new Set(photos.value.map((item) => item.id))
      const next = data.photos.map(toPhoto).filter((item) => !existing.has(item.id))
      photos.value = [...photos.value, ...next]
      hasMore.value = data.hasMore
      cursor.value = data.nextCursor
    } catch {
      // 分页失败保持当前列表，用户可以再次点击加载
    } finally {
      loadingMore.value = false
    }
  }

  // 按 id 确保照片存在：深链目标不在已加载分页时单独拉取并插回列表
  const ensurePhoto = async (id: number): Promise<AlbumPhoto> => {
    const loadedPhoto = photos.value.find((item) => item.id === id)
    if (loadedPhoto) return loadedPhoto

    // 我的相册里已有同一张时直接复用，避免重复请求
    const mine = myPhotos.value.find((item) => item.id === id)
    if (mine) {
      photos.value = [mine, ...photos.value].sort((a, b) => b.id - a.id)
      return mine
    }

    const { photo } = await fetchPhoto(id)
    const created = toPhoto(photo)
    photos.value = [created, ...photos.value].sort((a, b) => b.id - a.id)
    return created
  }

  // 我的照片：用户中心使用，服务端一次性返回当前账号上传的照片
  const loadMine = async (force = false) => {
    if (!user.isLoggedIn) {
      myPhotos.value = []
      mineLoaded = false
      return
    }
    if (mineLoaded && !force) return
    const { photos: list } = await fetchMyPhotos()
    myPhotos.value = list.map(toPhoto)
    mineLoaded = true
  }

  // 同一张照片可能同时存在于公共列表与我的相册，更新时两边一起处理
  const updateEverywhere = (id: number, update: (photo: AlbumPhoto) => AlbumPhoto) => {
    photos.value = photos.value.map((item) => (item.id === id ? update(item) : item))
    myPhotos.value = myPhotos.value.map((item) => (item.id === id ? update(item) : item))
  }

  // 权限规则：游客只能浏览下载；照片仅上传者本人可编辑/删除
  const canManagePhoto = (photo: AlbumPhoto) =>
    user.isLoggedIn && !!photo.owner && photo.owner === user.account

  // 上传照片：压缩后的 Blob 直接传服务端，成功后插到列表最前；可回传上传进度
  const addPhoto = async (
    file: Blob,
    description = '',
    filename?: string,
    onProgress?: (percent: number) => void,
    thumbnail?: Blob,
  ): Promise<AlbumPhoto> => {
    const { photo } = await uploadPhotoWithProgress(
      file,
      description,
      filename,
      onProgress,
      thumbnail,
    )
    const created = toPhoto(photo)
    photos.value.unshift(created)
    total.value += 1
    if (user.isLoggedIn) myPhotos.value.unshift(created)
    return created
  }

  // 删除照片：接口成功后从列表移除
  const removePhoto = async (id: number): Promise<void> => {
    await deletePhoto(id)
    photos.value = photos.value.filter((item) => item.id !== id)
    myPhotos.value = myPhotos.value.filter((item) => item.id !== id)
    total.value = Math.max(0, total.value - 1)
  }

  // 修改描述：接口成功后更新本地列表
  const updateDescription = async (id: number, description: string): Promise<void> => {
    const { photo } = await editPhotoDescription(id, description)
    const updated = toPhoto(photo)
    updateEverywhere(id, () => updated)
  }

  // 喜欢照片：服务端返回最新状态与数量，就地更新
  const toggleLike = async (id: number): Promise<void> => {
    const { liked, likeCount } = await togglePhotoLike(id)
    updateEverywhere(id, (photo) => ({ ...photo, liked, likeCount }))
  }

  // 发表评论：成功后追加到对应照片，灯箱实时更新
  const addComment = async (photoId: number, content: string): Promise<void> => {
    const { comment } = await createPhotoComment(photoId, content)
    updateEverywhere(photoId, (photo) => ({
      ...photo,
      comments: [...(photo.comments ?? []), toComment(comment)],
    }))
  }

  // 删除评论：仅本人可删，接口成功后从列表移除
  const removeComment = async (photoId: number, commentId: number): Promise<void> => {
    await deletePhotoComment(photoId, commentId)
    updateEverywhere(photoId, (photo) => ({
      ...photo,
      comments: (photo.comments ?? []).filter((item) => item.id !== commentId),
    }))
  }

  // 旧版本 localStorage 照片迁移：登录后把本地照片逐张上传到服务端
  const migrateLegacy = async (): Promise<MigrationResult | null> => {
    if (!user.isLoggedIn || !hasLegacyAlbum()) return null
    const result = await migrateLegacyAlbum()
    if (result.migrated > 0) {
      await load(true)
      await loadMine(true)
    }
    return result
  }

  // 实时刷新：只重拉第一页并与已加载的历史页合并，避免把翻过的页丢掉
  const syncFromRealtime = async () => {
    if (!loaded || loading.value) return
    const {
      photos: list,
      hasMore: more,
      total: count,
      nextCursor,
    } = await fetchPhotos({ fresh: true })
    const incoming = list.map(toPhoto)
    total.value = count

    const merged = new Map(photos.value.map((photo) => [photo.id, photo]))
    for (const photo of incoming) merged.set(photo.id, photo)
    photos.value = [...merged.values()].sort((a, b) => b.id - a.id)

    // 只加载了第一页时，游标跟随服务端；已翻过页则保持原游标
    if (photos.value.length <= incoming.length) {
      hasMore.value = more
      cursor.value = nextCursor
    }

    // 我的相册里已有的照片同步最新点赞/评论数量
    const incomingMap = new Map(incoming.map((photo) => [photo.id, photo]))
    myPhotos.value = myPhotos.value.map((photo) => incomingMap.get(photo.id) ?? photo)
  }

  let realtimeTimer: number | undefined
  onRealtime((event) => {
    if (event.type !== 'album' && event.type !== 'sync') return
    // 连续事件合并为一次刷新
    window.clearTimeout(realtimeTimer)
    realtimeTimer = window.setTimeout(() => {
      syncFromRealtime().catch(() => undefined)
    }, 400)
  })

  return {
    photos,
    myPhotos,
    loading,
    loadingMore,
    hasMore,
    total,
    load,
    loadMore,
    loadMine,
    ensurePhoto,
    migrateLegacy,
    canManagePhoto,
    addPhoto,
    removePhoto,
    updateDescription,
    toggleLike,
    addComment,
    removeComment,
  }
})

// 热更新时复用现有 store 实例，避免照片列表被重置
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAlbumStore, import.meta.hot))
}
