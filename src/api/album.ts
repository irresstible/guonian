// 相册接口：游客可读，登录用户可上传/编辑/删除自己的照片
import { ApiRequestError, apiRequest, refreshSession } from './http'

export interface PhotoDto {
  id: number
  description: string
  createdAt: string
  ownerId: number | null
  // 上传者账号：用于前端判断编辑/删除权限
  owner: string | null
  // 服务端图片地址，可直接用于 img/src 与下载
  url: string
  // 喜欢数
  likeCount?: number
  // 当前登录用户是否已喜欢
  liked?: boolean
  // 评论列表：按时间正序
  comments?: PhotoCommentDto[]
}

export interface PhotoCommentDto {
  id: number
  name: string
  content: string
  createdAt: string
  authorId: number
  author: string | null
  avatarUrl: string | null
}

// fresh 为 true 时附加时间戳，跳过边缘缓存拿最新数据（实时事件触发刷新用）
export const fetchPhotos = (fresh = false): Promise<{ ok: true; photos: PhotoDto[] }> =>
  apiRequest<{ ok: true; photos: PhotoDto[] }>(`/photos${fresh ? `?_rt=${Date.now()}` : ''}`)

// 带上传进度的照片上传：使用 XHR 才能拿到 progress 事件；401 时先刷新会话再重试一次
export const uploadPhotoWithProgress = (
  file: Blob,
  description: string,
  filename = 'photo.webp',
  onProgress?: (percent: number) => void,
): Promise<{ ok: true; photo: PhotoDto }> =>
  new Promise((resolve, reject) => {
    const send = (retried: boolean) => {
      const form = new FormData()
      form.append('file', file, filename)
      form.append('description', description)

      const xhr = new XMLHttpRequest()
      xhr.open('POST', '/api/v1/photos')
      xhr.withCredentials = true
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress?.(Math.round((event.loaded / event.total) * 100))
        }
      }
      xhr.onload = async () => {
        if (xhr.status === 401 && !retried) {
          const refreshed = await refreshSession().catch(() => false)
          if (refreshed) {
            send(true)
            return
          }
        }
        let data: { photo?: PhotoDto; error?: { code?: string; message?: string } } | null = null
        try {
          data = JSON.parse(xhr.responseText)
        } catch {
          data = null
        }
        if (xhr.status >= 200 && xhr.status < 300 && data?.photo) {
          onProgress?.(100)
          resolve({ ok: true, photo: data.photo })
          return
        }
        reject(
          new ApiRequestError(
            xhr.status,
            data?.error?.code ?? 'REQUEST_FAILED',
            data?.error?.message ?? '照片上传失败',
          ),
        )
      }
      xhr.onerror = () =>
        reject(new ApiRequestError(0, 'NETWORK_ERROR', '无法连接服务器，请确认后端已启动'))
      xhr.send(form)
    }
    send(false)
  })

export const editPhotoDescription = (
  id: number,
  description: string,
): Promise<{ ok: true; photo: PhotoDto }> =>
  apiRequest<{ ok: true; photo: PhotoDto }>(`/photos/${id}`, {
    method: 'PATCH',
    body: { description },
  })

export const deletePhoto = (id: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/photos/${id}`, { method: 'DELETE' })

// 喜欢照片：再次请求即取消
export const togglePhotoLike = (
  id: number,
): Promise<{ ok: true; liked: boolean; likeCount: number }> =>
  apiRequest<{ ok: true; liked: boolean; likeCount: number }>(`/photos/${id}/likes`, {
    method: 'POST',
  })

// 发表评论：登录用户可用
export const createPhotoComment = (
  photoId: number,
  content: string,
): Promise<{ ok: true; comment: PhotoCommentDto }> =>
  apiRequest<{ ok: true; comment: PhotoCommentDto }>(`/photos/${photoId}/comments`, {
    method: 'POST',
    body: { content },
  })

// 删除评论：仅评论作者本人可删
export const deletePhotoComment = (
  photoId: number,
  commentId: number,
): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/photos/${photoId}/comments/${commentId}`, { method: 'DELETE' })
