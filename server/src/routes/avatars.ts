import { Hono } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { blobToBytes } from '../lib/db'

const avatars = new Hono<AppEnv>()

// 公开读取头像：头像本身不敏感，允许游客与 <img> 直接访问
avatars.get('/:userId', async (c) => {
  const userId = Number(c.req.param('userId'))
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new ApiError(404, 'NOT_FOUND', '头像不存在')
  }

  const row = await c.env.DB.prepare('SELECT avatar_bytes, avatar_mime FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<{ avatar_bytes: unknown; avatar_mime: string | null }>()
  if (!row?.avatar_bytes || !row.avatar_mime) throw new ApiError(404, 'NOT_FOUND', '头像不存在')

  const headers = new Headers({
    'content-type': row.avatar_mime,
    'cache-control': 'public, max-age=86400',
  })
  return new Response(blobToBytes(row.avatar_bytes), { headers })
})

export default avatars
