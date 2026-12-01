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

// 图形验证码：后端生成 SVG 与答案，前端只读取图片；提交时回传 id + 用户输入
export interface CaptchaPayload {
  captchaId: string
  captchaInput: string
}

export interface CaptchaChallenge {
  ok: true
  captchaId: string
  // data:image/svg+xml;base64,... 直接绑定到 <img src>
  image: string
  expiresInSeconds: number
  // 演示环境返回，便于自动化测试；前端 UI 不展示
  demoAnswer?: string
}

export const fetchCaptcha = (): Promise<CaptchaChallenge> =>
  apiRequest<CaptchaChallenge>('/auth/captcha')

// 注册第一步：校验手机号后生成验证码（演示环境没有短信通道，验证码写入服务端 D1 供管理员查询）
export const sendRegisterCode = (
  account: string,
): Promise<{ ok: true; expiresInSeconds: number }> =>
  apiRequest<{ ok: true; expiresInSeconds: number }>('/auth/register-code', {
    method: 'POST',
    body: { account },
  })

export const registerAccount = (payload: {
  account: string
  password: string
  nickname?: string
  code: string
}): Promise<SessionResponse> =>
  apiRequest<SessionResponse>('/auth/register', { method: 'POST', body: payload })

export const loginAccount = (
  account: string,
  password: string,
  captcha: CaptchaPayload,
): Promise<SessionResponse> =>
  apiRequest<SessionResponse>('/auth/login', {
    method: 'POST',
    body: { account, password, ...captcha },
  })

export const fetchMe = (): Promise<SessionResponse> => apiRequest<SessionResponse>('/auth/me')

// 更新昵称/个性签名，未传字段保持原值
export const updateAccount = (patch: {
  nickname?: string
  signature?: string
}): Promise<SessionResponse> =>
  apiRequest<SessionResponse>('/auth/me', { method: 'PATCH', body: patch })

// 上传头像：后端存 R2 并返回新的 avatarUrl
export const uploadAvatar = (file: Blob, filename = 'avatar.jpg'): Promise<SessionResponse> => {
  const form = new FormData()
  form.append('avatar', file, filename)
  return apiRequest<SessionResponse>('/auth/me/avatar', { method: 'POST', body: form })
}

export const logoutSession = (): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/auth/logout', { method: 'POST' })

// 登录设备：只返回未过期的会话，current 标记当前浏览器
export interface AuthSession {
  id: string
  current: boolean
  userAgent: string
  ipAddress: string
  createdAt: string
  lastUsedAt: string
  expiresAt: string
}

export const fetchAuthSessions = (): Promise<{ ok: true; sessions: AuthSession[] }> =>
  apiRequest<{ ok: true; sessions: AuthSession[] }>('/auth/sessions')

export const revokeAuthSession = (id: string): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/auth/sessions/revoke', { method: 'POST', body: { id } })

export const revokeOtherAuthSessions = (): Promise<{ ok: true; revoked: number }> =>
  apiRequest<{ ok: true; revoked: number }>('/auth/sessions/revoke-others', { method: 'POST' })

// 注销账户：密码 + 完整账号双重确认，服务端删除账号及全部关联数据
export const deleteAccount = (password: string, confirm: string): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/auth/me', {
    method: 'DELETE',
    body: { password, confirm },
  })

// 修改密码：登录状态下校验当前密码；其他已登录设备会被退出，当前会话保留
export const changePassword = (currentPassword: string, newPassword: string): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/auth/me/password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  })

// 找回密码：服务端生成验证码并写入 D1，接口不返回明文
export const sendPasswordCode = (
  account: string,
): Promise<{ ok: true; expiresInSeconds: number }> =>
  apiRequest<{ ok: true; expiresInSeconds: number }>('/auth/sms-code', {
    method: 'POST',
    body: { account },
  })

// 找回密码：验证码校验通过后重置密码，并吊销该账号的旧会话
export const resetPassword = (
  account: string,
  code: string,
  password: string,
): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/auth/reset-password', {
    method: 'POST',
    body: { account, code, password },
  })
