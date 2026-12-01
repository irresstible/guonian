import { ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  createPhotoComment,
  deletePhoto,
  deletePhotoComment,
  editPhotoDescription,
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
  const loading = ref(false)
  let loaded = false

  // 拉取照片列表：游客也会调用
  const load = async (force = false) => {
    if (loading.value || (loaded && !force)) return
    loading.value = true
    try {
      const { photos: list } = await fetchPhotos()
      photos.value = list.map(toPhoto)
      loaded = true
    } finally {
      loading.value = false
    }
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
  ): Promise<AlbumPhoto> => {
    const { photo } = await uploadPhotoWithProgress(file, description, filename, onProgress)
    const created = toPhoto(photo)
    photos.value.unshift(created)
    return created
  }

  // 删除照片：接口成功后从列表移除
  const removePhoto = async (id: number): Promise<void> => {
    await deletePhoto(id)
    photos.value = photos.value.filter((item) => item.id !== id)
  }

  // 修改描述：接口成功后更新本地列表
  const updateDescription = async (id: number, description: string): Promise<void> => {
    const { photo } = await editPhotoDescription(id, description)
    const index = photos.value.findIndex((item) => item.id === id)
    if (index !== -1) photos.value[index] = toPhoto(photo)
  }

  // 喜欢照片：服务端返回最新状态与数量，就地更新
  const toggleLike = async (id: number): Promise<void> => {
    const { liked, likeCount } = await togglePhotoLike(id)
    const target = photos.value.find((item) => item.id === id)
    if (target) {
      target.liked = liked
      target.likeCount = likeCount
    }
  }

  // 发表评论：成功后追加到对应照片，灯箱实时更新
  const addComment = async (photoId: number, content: string): Promise<void> => {
    const { comment } = await createPhotoComment(photoId, content)
    const target = photos.value.find((item) => item.id === photoId)
    if (target) target.comments = [...(target.comments ?? []), toComment(comment)]
  }

  // 删除评论：仅本人可删，接口成功后从列表移除
  const removeComment = async (photoId: number, commentId: number): Promise<void> => {
    await deletePhotoComment(photoId, commentId)
    const target = photos.value.find((item) => item.id === photoId)
    if (target) target.comments = (target.comments ?? []).filter((item) => item.id !== commentId)
  }

  // 旧版本 localStorage 照片迁移：登录后把本地照片逐张上传到服务端
  const migrateLegacy = async (): Promise<MigrationResult | null> => {
    if (!user.isLoggedIn || !hasLegacyAlbum()) return null
    const result = await migrateLegacyAlbum()
    if (result.migrated > 0) await load(true)
    return result
  }

  // 实时刷新：他人上传/删除/喜欢/评论后整体重拉（跳过边缘缓存）
  const syncFromRealtime = async () => {
    if (!loaded || loading.value) return
    loading.value = true
    try {
      const { photos: list } = await fetchPhotos(true)
      photos.value = list.map(toPhoto)
    } finally {
      loading.value = false
    }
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
    loading,
    load,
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
