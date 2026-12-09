// 头像公开读取接口。D1 只存 avatar_key / avatar_mime，二进制在 KV。
// 头像不属于敏感数据，因此无需鉴权，允许游客与 <img> 直接访问。

import { Hono } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { getImage } from '../lib/storage'

const avatars = new Hono<AppEnv>()

// 公开读取头像：头像本身不敏感，允许游客与 <img> 直接访问
avatars.get('/:userId', async (c) => {
  const userId = Number(c.req.param('userId'))
  // 非法 id 与“无头像”同样返回 404，避免暴露用户是否存在
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new ApiError(404, 'NOT_FOUND', '头像不存在')
  }

  const row = await c.env.DB.prepare(
    'SELECT avatar_key, avatar_mime FROM profiles WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ avatar_key: string | null; avatar_mime: string | null }>()
  // 元数据与二进制缺一即视为无头像，统一按不存在处理
  const bytes = await getImage(c.env, row?.avatar_key ?? null)
  if (!bytes || !row?.avatar_mime) throw new ApiError(404, 'NOT_FOUND', '头像不存在')

  // 头像地址带版本参数，内容不可变，因此可放心长缓存一天
  const headers = new Headers({
    'content-type': row.avatar_mime,
    'cache-control': 'public, max-age=86400',
  })
  return new Response(bytes, { headers })
})

export default avatars
