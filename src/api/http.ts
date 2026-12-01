// 统一 API 请求封装：同域 Cookie 鉴权、JSON 解析、401 自动刷新一次。
// 所有失败统一抛 ApiRequestError，调用方只需按 status/code/message 处理。
// 登录/注册/刷新/登出等会话接口不参与自动续期，避免刷新死循环。
const API_PREFIX = '/api/v1'

// 401 续期白名单：命中这些路径直接抛错，交由登录页处理
const NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']

// 业务错误对象：保留 HTTP 状态、后端错误码与附加信息，供页面按需分支
export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await send(path, options)

  // 访问令牌过期时尝试用刷新令牌续期，成功后原请求重放一次
  if (response.status === 401 && !NO_REFRESH_PATHS.includes(path)) {
    const refreshed = await refreshSession()
    if (refreshed) return parseResponse<T>(await send(path, options))
  }

  return parseResponse<T>(response)
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  // FormData 由浏览器自动生成 multipart 边界，不能手动设置 Content-Type
  const isFormData = options.body instanceof FormData
  try {
    return await fetch(`${API_PREFIX}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers:
        options.body === undefined || isFormData
          ? undefined
          : { 'content-type': 'application/json' },
      body:
        options.body === undefined
          ? undefined
          : isFormData
            ? (options.body as FormData)
            : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', '无法连接服务器，请确认后端已启动')
  }
}

// 统一解析响应：非 JSON 或字段缺失时回退默认文案，保证错误对象结构稳定
async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }

  if (!response.ok) {
    const error = (
      data as { error?: { code?: string; message?: string; details?: unknown } } | null
    )?.error
    throw new ApiRequestError(
      response.status,
      error?.code ?? 'REQUEST_FAILED',
      error?.message ?? `请求失败（${response.status}）`,
      error?.details,
    )
  }

  return data as T
}

// 并发 401 时只发一次刷新请求，其余请求共用结果
let refreshing: Promise<boolean> | null = null

// 供 XHR 上传等非 fetch 请求在 401 后手动续期
export function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const response = await send('/auth/refresh', { method: 'POST' })
        return response.ok
      } catch {
        return false
      } finally {
        refreshing = null
      }
    })()
  }
  return refreshing
}
