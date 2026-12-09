// 统一 API 请求封装：同域 Cookie 鉴权、JSON 解析、401 自动刷新一次。
// 所有失败统一抛 ApiRequestError，调用方只需按 status/code/message 处理。
// 登录/注册/刷新/登出等会话接口不参与自动续期，避免刷新死循环。
const API_PREFIX = '/api/v1'

// 401 续期白名单：命中这些路径直接抛错，交由登录页处理
const NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']

// 跨境链路容易被重置：只重试安全请求与幂等写接口，避免重复提交业务数据。
// 聊天消息带 clientId、已读与登录/登出均可安全重放；注册、发祝福等不重试。
const RETRYABLE_WRITE_PATHS = [
  '/auth/login',
  '/auth/logout',
  '/auth/refresh',
  '/notifications/read',
  '/chat/messages',
]
const MAX_RETRIES = 2
const RETRY_DELAYS = [300, 900]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// 网络层失败（如连接被重置）与 5xx 才值得重试，4xx 直接交给调用方处理
const isRetryableStatus = (status: number) => status >= 500 && status <= 599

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
  const method = options.method ?? 'GET'
  const retryable = method === 'GET' || RETRYABLE_WRITE_PATHS.includes(path)
  const response = await sendWithRetry(path, options, retryable)

  // 访问令牌过期时尝试用刷新令牌续期，成功后原请求重放一次
  if (response.status === 401 && !NO_REFRESH_PATHS.includes(path)) {
    const refreshed = await refreshSession()
    if (refreshed) return parseResponse<T>(await sendWithRetry(path, options, retryable))
  }

  return parseResponse<T>(response)
}

// 带退避的重试：仅对可安全重放的请求生效，离线时不做无意义等待
async function sendWithRetry(
  path: string,
  options: RequestOptions,
  retryable: boolean,
): Promise<Response> {
  const canRetry = retryable && (typeof navigator === 'undefined' || navigator.onLine !== false)
  const maxRetries = canRetry ? MAX_RETRIES : 0

  let lastError: unknown = null
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (attempt > 0) await sleep(RETRY_DELAYS[attempt - 1] ?? 1500)
    try {
      const response = await send(path, options)
      if (attempt === maxRetries || !isRetryableStatus(response.status)) return response
      // 丢弃本次响应体，避免连接悬挂后再重试
      try {
        await response.body?.cancel()
      } catch {
        // 取消失败不影响后续重试
      }
    } catch (error) {
      if (attempt === maxRetries) throw error
      lastError = error
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ApiRequestError(0, 'NETWORK_ERROR', '网络连接异常，请稍后重试')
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
    throw new ApiRequestError(0, 'NETWORK_ERROR', '网络连接被重置，请检查网络后重试')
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
