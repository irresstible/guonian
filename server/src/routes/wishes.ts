import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { blobToBytes } from '../lib/db'
import { cachedJson } from '../lib/cache'
import { requireAuth } from '../middleware/auth'

const wishes = new Hono<AppEnv>()

const MAX_CONTENT_LENGTH = 120
const MAX_REPLY_LENGTH = 120
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100

interface ReplyRow {
  id: number
  wish_id: number
  user_id: number
  name: string
  content: string
  created_at: string
  account: string | null
  has_avatar: number
}

interface ReplyDto {
  id: number
  name: string
  content: string
  createdAt: string
  author: string | null
  authorId: number
  avatarUrl: string | null
}

// 一次性批量取回复，避免每条祝福都单独查一次
async function loadReplies(db: D1Database, wishIds: number[]): Promise<Map<number, ReplyDto[]>> {
  const map = new Map<number, ReplyDto[]>()
  if (wishIds.length === 0) return map

  const placeholders = wishIds.map(() => '?').join(', ')
  const { results } = await db
    .prepare(
      `SELECT r.id, r.wish_id, r.user_id, r.name, r.content, r.created_at,
              u.account, p.avatar_bytes IS NOT NULL AS has_avatar
       FROM wish_replies r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN profiles p ON p.user_id = r.user_id
       WHERE r.wish_id IN (${placeholders})
       ORDER BY r.id ASC`,
    )
    .bind(...wishIds)
    .all<ReplyRow>()

  for (const r of results) {
    const list = map.get(r.wish_id) ?? []
    list.push({
      id: r.id,
      name: r.name,
      content: r.content,
      createdAt: r.created_at,
      author: r.account,
      authorId: r.user_id,
      avatarUrl: r.has_avatar ? `/api/v1/avatars/${r.user_id}` : null,
    })
    map.set(r.wish_id, list)
  }
  return map
}

// 游客可读：支持「最新 / 最热」排序与分页，并走边缘缓存
wishes.get('/', async (c) =>
  cachedJson(c, async () => {
    const limit = clampNumber(c.req.query('limit'), DEFAULT_LIMIT, 1, MAX_LIMIT)
    const offset = clampNumber(c.req.query('offset'), 0, 0, Number.MAX_SAFE_INTEGER)
    const hot = c.req.query('sort') === 'hot'
    const orderBy = hot ? 'reply_count DESC, w.id DESC' : 'w.id DESC'

    const { results } = await c.env.DB.prepare(
      `SELECT w.id, w.name, w.content, w.created_at, w.user_id,
              w.avatar_snapshot IS NOT NULL AS has_avatar, u.account,
              (SELECT COUNT(*) FROM wish_replies r WHERE r.wish_id = w.id) AS reply_count
       FROM wishes w LEFT JOIN users u ON u.id = w.user_id
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
    )
      .bind(limit, offset)
      .all<{
        id: number
        name: string
        content: string
        created_at: string
        user_id: number | null
        has_avatar: number
        account: string | null
        reply_count: number
      }>()

    const replyMap = await loadReplies(c.env.DB, results.map((r) => r.id))

    return c.json({
      ok: true,
      hasMore: results.length === limit,
      wishes: results.map((r) => ({
        id: r.id,
        name: r.name,
        content: r.content,
        createdAt: r.created_at,
        ownerId: r.user_id,
        owner: r.account,
        avatarUrl: r.has_avatar && r.user_id ? `/api/v1/wishes/${r.id}/avatar` : null,
        replyCount: r.reply_count,
        replies: replyMap.get(r.id) ?? [],
      })),
    })
  }),
)

// 我发布的祝福：用户中心使用，不受分页影响
wishes.get('/mine', requireAuth, async (c) => {
  const { id: userId, account } = c.get('user')

  const { results } = await c.env.DB.prepare(
    `SELECT w.id, w.name, w.content, w.created_at, w.user_id,
            w.avatar_snapshot IS NOT NULL AS has_avatar
     FROM wishes w
     WHERE w.user_id = ?
     ORDER BY w.id DESC
     LIMIT 100`,
  )
    .bind(userId)
    .all<{
      id: number
      name: string
      content: string
      created_at: string
      user_id: number | null
      has_avatar: number
    }>()

  const replyMap = await loadReplies(c.env.DB, results.map((r) => r.id))
  return c.json({
    ok: true,
    wishes: results.map((r) => ({
      id: r.id,
      name: r.name,
      content: r.content,
      createdAt: r.created_at,
      ownerId: r.user_id,
      owner: account,
      avatarUrl: r.has_avatar ? `/api/v1/wishes/${r.id}/avatar` : null,
      replies: replyMap.get(r.id) ?? [],
    })),
  })
})

// 我发出的回复：用户中心「我的回复」页签使用
wishes.get('/replies/mine', requireAuth, async (c) => {
  const { id: userId } = c.get('user')

  const { results } = await c.env.DB.prepare(
    `SELECT r.id, r.wish_id, r.content, r.created_at,
            w.content AS wish_content, w.user_id AS wish_owner_id
     FROM wish_replies r
     JOIN wishes w ON w.id = r.wish_id
     WHERE r.user_id = ?
     ORDER BY r.id DESC
     LIMIT 100`,
  )
    .bind(userId)
    .all<{
      id: number
      wish_id: number
      content: string
      created_at: string
      wish_content: string
      wish_owner_id: number | null
    }>()

  return c.json({
    ok: true,
    replies: results.map((r) => ({
      id: r.id,
      wishId: r.wish_id,
      content: r.content,
      createdAt: r.created_at,
      wishContent: r.wish_content,
      wishOwnerId: r.wish_owner_id,
    })),
  })
})

// 公开读取祝福的头像快照（不随用户改头像而变化）
wishes.get('/:id/avatar', async (c) => {
  const wishId = parseId(c.req.param('id'))
  const row = await c.env.DB.prepare('SELECT avatar_snapshot, avatar_mime FROM wishes WHERE id = ?')
    .bind(wishId)
    .first<{ avatar_snapshot: unknown; avatar_mime: string | null }>()
  if (!row?.avatar_snapshot || !row.avatar_mime) throw new ApiError(404, 'NOT_FOUND', '头像不存在')

  const headers = new Headers({
    'content-type': row.avatar_mime,
    'cache-control': 'public, max-age=31536000, immutable',
  })
  return new Response(blobToBytes(row.avatar_snapshot), { headers })
})

// 发布祝福：昵称与头像由服务端按当前资料生成快照
wishes.post('/', requireAuth, async (c) => {
  const { id: userId, account } = c.get('user')
  const content = await readContent(c)

  const profile = await c.env.DB.prepare(
    'SELECT nickname, avatar_bytes, avatar_mime FROM profiles WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ nickname: string | null; avatar_bytes: ArrayBuffer | null; avatar_mime: string | null }>()

  const name = profile?.nickname ?? account
  const row = await c.env.DB.prepare(
    `INSERT INTO wishes (user_id, name, avatar_snapshot, avatar_mime, content)
     VALUES (?, ?, ?, ?, ?)
     RETURNING id, name, content, created_at, user_id`,
  )
    .bind(
      userId,
      name,
      profile?.avatar_bytes ?? null,
      profile?.avatar_mime ?? null,
      content,
    )
    .first<{ id: number; name: string; content: string; created_at: string; user_id: number | null }>()

  if (!row) throw new ApiError(500, 'INTERNAL', '祝福发布失败')
  const hasAvatar = Boolean(profile?.avatar_bytes && profile?.avatar_mime)
  return c.json({
    ok: true,
    wish: {
      id: row.id,
      name: row.name,
      content: row.content,
      createdAt: row.created_at,
      ownerId: row.user_id,
      owner: account,
      avatarUrl: hasAvatar ? `/api/v1/wishes/${row.id}/avatar` : null,
      replies: [],
    },
  }, 201)
})

// 编辑祝福：仅本人可改
wishes.patch('/:id', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const wishId = parseId(c.req.param('id'))
  const content = await readContent(c)

  const result = await c.env.DB.prepare(
    'UPDATE wishes SET content = ? WHERE id = ? AND user_id = ?',
  )
    .bind(content, wishId, userId)
    .run()

  if (result.meta.changes === 0) {
    throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在或无权修改')
  }

  const row = await c.env.DB.prepare(
    `SELECT w.id, w.name, w.content, w.created_at, w.user_id,
            w.avatar_snapshot IS NOT NULL AS has_avatar, u.account
     FROM wishes w LEFT JOIN users u ON u.id = w.user_id
     WHERE w.id = ?`,
  )
    .bind(wishId)
    .first<{
      id: number
      name: string
      content: string
      created_at: string
      user_id: number | null
      has_avatar: number
      account: string | null
    }>()

  if (!row) throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在')
  const replyMap = await loadReplies(c.env.DB, [wishId])
  return c.json({
    ok: true,
    wish: {
      id: row.id,
      name: row.name,
      content: row.content,
      createdAt: row.created_at,
      ownerId: row.user_id,
      owner: row.account,
      avatarUrl: row.has_avatar && row.id ? `/api/v1/wishes/${row.id}/avatar` : null,
      replies: replyMap.get(wishId) ?? [],
    },
  })
})

// 回复祝福：登录后可回复他人发布的祝福，回复绑定当前账号
wishes.post('/:id/replies', requireAuth, async (c) => {
  const { id: userId, account } = c.get('user')
  const wishId = parseId(c.req.param('id'))
  const content = await readContent(c, MAX_REPLY_LENGTH, '回复内容')

  const wish = await c.env.DB.prepare('SELECT user_id FROM wishes WHERE id = ?')
    .bind(wishId)
    .first<{ user_id: number | null }>()
  if (!wish) throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在')
  if (wish.user_id === userId) {
    throw new ApiError(403, 'REPLY_FORBIDDEN', '不能回复自己发布的祝福')
  }

  const profile = await c.env.DB.prepare(
    'SELECT nickname, avatar_bytes IS NOT NULL AS has_avatar FROM profiles WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ nickname: string | null; has_avatar: number }>()

  const name = profile?.nickname ?? account
  const row = await c.env.DB.prepare(
    `INSERT INTO wish_replies (wish_id, user_id, name, content)
     VALUES (?, ?, ?, ?)
     RETURNING id, name, content, created_at`,
  )
    .bind(wishId, userId, name, content)
    .first<{ id: number; name: string; content: string; created_at: string }>()

  if (!row) throw new ApiError(500, 'INTERNAL', '回复发布失败')
  return c.json(
    {
      ok: true,
      reply: {
        id: row.id,
        name: row.name,
        content: row.content,
        createdAt: row.created_at,
        author: account,
        authorId: userId,
        avatarUrl: profile?.has_avatar ? `/api/v1/avatars/${userId}` : null,
      },
    },
    201,
  )
})

// 撤回回复：仅回复作者本人可撤回
wishes.delete('/:id/replies/:replyId', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const wishId = parseId(c.req.param('id'))
  const replyId = parseId(c.req.param('replyId'))

  const result = await c.env.DB.prepare(
    'DELETE FROM wish_replies WHERE id = ? AND wish_id = ? AND user_id = ?',
  )
    .bind(replyId, wishId, userId)
    .run()

  if (result.meta.changes === 0) {
    throw new ApiError(404, 'REPLY_NOT_FOUND', '回复不存在或无权撤回')
  }
  return c.json({ ok: true })
})

// 删除祝福：仅本人可删
wishes.delete('/:id', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const wishId = parseId(c.req.param('id'))

  await c.env.DB.prepare('DELETE FROM wish_replies WHERE wish_id = ?').bind(wishId).run()
  const result = await c.env.DB.prepare('DELETE FROM wishes WHERE id = ? AND user_id = ?')
    .bind(wishId, userId)
    .run()

  if (result.meta.changes === 0) {
    throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在或无权删除')
  }
  return c.json({ ok: true })
})

function clampNumber(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.trunc(parsed), min), max)
}

function parseId(value: string): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '祝福编号不合法')
  }
  return id
}

async function readContent(
  c: Context<AppEnv>,
  maxLength = MAX_CONTENT_LENGTH,
  label = '祝福内容',
): Promise<string> {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON')
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象')
  }

  const content = (body as { content?: unknown }).content
  if (typeof content !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}必须是字符串`, { field: 'content' })
  }
  const trimmed = content.trim()
  if (trimmed.length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}不能为空`, { field: 'content' })
  }
  if (trimmed.length > maxLength) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}不能超过 ${maxLength} 个字符`, {
      field: 'content',
    })
  }
  return trimmed
}

export default wishes
