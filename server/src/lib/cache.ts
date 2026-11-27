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
  // 本地或测试环境没有 Cache API 时直接回源
  if (!cache) return produce()

  const key = new Request(c.req.url, { method: 'GET' })
  const hit = await cache.match(key)
  if (hit) return hit

  const fresh = await produce()
  if (!fresh.ok || fresh.status === 204) return fresh

  const headers = new Headers(fresh.headers)
  headers.set(
    'Cache-Control',
    `public, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=${CACHE_SWR_SECONDS}`,
  )
  const response = new Response(fresh.body, { status: fresh.status, headers })

  const put = cache.put(key, response.clone())
  try {
    c.executionCtx.waitUntil(put)
  } catch {
    await put
  }
  return response
}
