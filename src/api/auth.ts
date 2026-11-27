// 鉴权接口：与 Workers 端 /api/v1/auth 对应
import { apiRequest } from './http'

export interface AuthUser {
  id: number
  account: string
  nickname: string
  signature: string
  avatarKey: string | null
  avatarUrl: string | null
}

interface SessionResponse {
  ok: true
  user: AuthUser
}

export const registerAccount = (payload: {
  account: string
  password: string
  nickname?: string
}): Promise<SessionResponse> =>
  apiRequest<SessionResponse>('/auth/register', { method: 'POST', body: payload })

export const loginAccount = (account: string, password: string): Promise<SessionResponse> =>
  apiRequest<SessionResponse>('/auth/login', { method: 'POST', body: { account, password } })

export const fetchMe = (): Promise<SessionResponse> => apiRequest<SessionResponse>('/auth/me')

// 更新昵称/个性签名，未传字段保持原值
export const updateAccount = (patch: {
  nickname?: string
  signature?: string
}): Promise<SessionResponse> => apiRequest<SessionResponse>('/auth/me', { method: 'PATCH', body: patch })

// 上传头像：后端存 R2 并返回新的 avatarUrl
export const uploadAvatar = (file: Blob, filename = 'avatar.jpg'): Promise<SessionResponse> => {
  const form = new FormData()
  form.append('avatar', file, filename)
  return apiRequest<SessionResponse>('/auth/me/avatar', { method: 'POST', body: form })
}

export const logoutSession = (): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/auth/logout', { method: 'POST' })
