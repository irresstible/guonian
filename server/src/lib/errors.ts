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
