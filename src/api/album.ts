// 相册接口：游客可读，登录用户可上传/编辑/删除自己的照片
import { apiRequest } from './http'

export interface PhotoDto {
  id: number
  description: string
  createdAt: string
  ownerId: number | null
  // 上传者账号：用于前端判断编辑/删除权限
  owner: string | null
  // 服务端图片地址，可直接用于 img/src 与下载
  url: string
}

export const fetchPhotos = (): Promise<{ ok: true; photos: PhotoDto[] }> =>
  apiRequest<{ ok: true; photos: PhotoDto[] }>('/photos')

export const uploadPhoto = (
  file: Blob,
  description: string,
  filename = 'photo.jpg',
): Promise<{ ok: true; photo: PhotoDto }> => {
  const form = new FormData()
  form.append('file', file, filename)
  form.append('description', description)
  return apiRequest<{ ok: true; photo: PhotoDto }>('/photos', { method: 'POST', body: form })
}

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
