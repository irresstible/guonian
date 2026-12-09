// 公开只读接口的边缘缓存封装（Cache API）。
// 以请求 URL 为键，只缓存 2xx 响应；TTL 到期后由 stale-while-revalidate
// 在后台回源，避免瞬时过期造成缓存击穿。

import type { Context } from 'hono'
import type { AppEnv } from './env'

// 公开只读接口走边缘缓存：20 秒内直接命中，过期后由 stale-while-revalidate 兜底
const CACHE_TTL_SECONDS = 20
const CACHE_SWR_SECONDS = 40

export async function cachedJson(
  c: Context<AppEnv>,
  produce: () => Promise<Response>,
): Promise<Response> {
  let cache: Cache | undefined
  try {
    cache = caches.default
  } catch {
    cache = undefined
  }
  // 非 Workers 环境（单测/本地 node）没有 caches.default，直接回源
  if (!cache) return produce()

  // 统一用 GET 作为缓存键，忽略原始请求可能携带的方法差异
  const key = new Request(c.req.url, { method: 'GET' })
  // 命中直接返回，不再进入回源与写入流程
  const hit = await cache.match(key)
  if (hit) return hit

  const fresh = await produce()
  // 只缓存成功且非空的响应，避免把 4xx/5xx 也写进边缘缓存
  if (!fresh.ok || fresh.status === 204) return fresh

  const headers = new Headers(fresh.headers)
  headers.set(
    'Cache-Control',
    `public, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=${CACHE_SWR_SECONDS}`,
  )
  const response = new Response(fresh.body, { status: fresh.status, headers })

  const put = cache.put(key, response.clone())
  // 有执行上下文时异步写入；测试环境无 waitUntil 则退化为等待写入完成
  try {
    c.executionCtx.waitUntil(put)
  } catch {
    await put
  }
  return response
}
