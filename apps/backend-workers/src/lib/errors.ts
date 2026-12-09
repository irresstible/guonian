// 统一错误模型：业务层抛 ApiError，由入口的 onError 统一转成 JSON 响应。
// code 供前端做分支判断，message 面向用户展示，二者职责不混用。

import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

// 接口统一错误结构：{ ok: false, error: { code, message, details } }
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

// details 为空时不输出该字段，保持响应结构稳定且不产生 null 噪音
export function errorResponse(c: Context, err: ApiError): Response {
  return c.json(
    {
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details === undefined ? {} : { details: err.details }),
      },
    },
    err.status as ContentfulStatusCode,
  )
}
