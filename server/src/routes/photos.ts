import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv, AuthUser } from '../lib/env'
import { ApiError } from '../lib/errors'
import { deleteImages, getImage, putImage } from '../lib/storage'
import { cachedJson } from '../lib/cache'
import { broadcast } from '../lib/realtime'
import { optionalAuth, requireAuth } from '../middleware/auth'

const photos = new Hono<AppEnv>()

const MAX_DESCRIPTION_LENGTH = 60
const MAX_COMMENT_LENGTH = 200
const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const PHOTO_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

interface PhotoRow {
  id: number
  description: string
  created_at: string
  owner_id: number | null
  account: string | null
  like_count?: number
}

interface PhotoCommentDto {
  id: number
  name: string
  content: string
  createdAt: string
  authorId: number
  author: string | null
  avatarUrl: string | null
}

interface CommentRow {
  id: number
  photo_id: number
  user_id: number
  name: string
  content: string
  created_at: string
  account: string | null
  has_avatar: number
}

// 游客可读：相册列表（走边缘缓存）；登录用户额外返回自己的喜欢状态
photos.get('/', optionalAuth, async (c) => {
  const viewer = c.get('user') as AuthUser | undefined

  const produce = async () => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.id, p.description, p.created_at, p.owner_id, u.account,
              (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS like_count
       FROM photos p LEFT JOIN users u ON u.id = p.owner_id
       ORDER BY p.id DESC`,
    ).all<PhotoRow>()

    const likedIds = await loadLikedIds(
      c.env.DB,
      results.map((r) => r.id),
      viewer?.id,
    )
    const commentMap = await loadComments(
      c.env.DB,
      results.map((r) => r.id),
    )

    return c.json({
      ok: true,
      photos: results.map((row) =>
        toPhotoDto(row, likedIds.has(row.id), commentMap.get(row.id) ?? []),
      ),
    })
  }

  // 登录响应包含个人喜欢状态，不能命中公共缓存
  return viewer ? produce() : cachedJson(c, produce)
})

// 上传照片：登录用户可用，图片二进制存 KV，D1 只存键与 MIME
photos.post('/', requireAuth, async (c) => {
  const { id: userId, account } = c.get('user')

  let form: FormData
  try {
    form = await c.req.formData()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '请使用 multipart/form-data 上传照片')
  }

  const file = form.get('file')
  if (!(file instanceof File)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请选择要上传的照片')
  }
  if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
    throw new ApiError(400, 'VALIDATION_ERROR', '照片大小需在 5MB 以内')
  }
  if (!PHOTO_TYPES[file.type]) {
    throw new ApiError(400, 'VALIDATION_ERROR', '仅支持 JPG、PNG 或 WebP 图片')
  }
  const description = normalizeDescription(form.get('description'))

  const bytes = await file.arrayBuffer()
  const storageKey = await putImage(c.env, 'photo', bytes)
  const row = await c.env.DB.prepare(
    `INSERT INTO photos (owner_id, storage_key, content_mime, description)
     VALUES (?, ?, ?, ?)
     RETURNING id, description, created_at, owner_id`,
  )
    .bind(userId, storageKey, file.type, description)
    .first<Omit<PhotoRow, 'account'>>()

  if (!row) {
    await deleteImages(c.env, [storageKey])
    throw new ApiError(500, 'INTERNAL', '照片保存失败')
  }
  broadcast(c, { type: 'album', action: 'created', actor: userId })
  return c.json({ ok: true, photo: toPhotoDto({ ...row, account }, false, []) }, 201)
})

// 修改照片描述：仅本人可改
photos.patch('/:id', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const photoId = parseId(c.req.param('id'))
  const description = normalizeDescription(await readDescription(c))

  const result = await c.env.DB.prepare(
    'UPDATE photos SET description = ? WHERE id = ? AND owner_id = ?',
  )
    .bind(description, photoId, userId)
    .run()

  if (result.meta.changes === 0) {
    throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在或无权修改')
  }

  const row = await c.env.DB.prepare(
    `SELECT p.id, p.description, p.created_at, p.owner_id, u.account,
            (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS like_count
     FROM photos p LEFT JOIN users u ON u.id = p.owner_id
     WHERE p.id = ?`,
  )
    .bind(photoId)
    .first<PhotoRow>()

  if (!row) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')
  broadcast(c, { type: 'album', action: 'updated', actor: userId })
  const liked = Boolean(
    await c.env.DB.prepare('SELECT 1 FROM photo_likes WHERE photo_id = ? AND user_id = ?')
      .bind(photoId, userId)
      .first(),
  )
  const commentMap = await loadComments(c.env.DB, [photoId])
  return c.json({
    ok: true,
    photo: toPhotoDto(row, liked, commentMap.get(photoId) ?? []),
  })
})

// 喜欢照片：同一用户再次请求即取消
photos.post('/:id/likes', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const photoId = parseId(c.req.param('id'))

  const photo = await c.env.DB.prepare('SELECT id FROM photos WHERE id = ?')
    .bind(photoId)
    .first<{ id: number }>()
  if (!photo) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

  const existing = await c.env.DB.prepare(
    'SELECT 1 FROM photo_likes WHERE photo_id = ? AND user_id = ?',
  )
    .bind(photoId, userId)
    .first()

  let liked: boolean
  if (existing) {
    await c.env.DB.prepare('DELETE FROM photo_likes WHERE photo_id = ? AND user_id = ?')
      .bind(photoId, userId)
      .run()
    liked = false
  } else {
    await c.env.DB.prepare('INSERT INTO photo_likes (photo_id, user_id) VALUES (?, ?)')
      .bind(photoId, userId)
      .run()
    liked = true
  }

  const countRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS total FROM photo_likes WHERE photo_id = ?',
  )
    .bind(photoId)
    .first<{ total: number }>()
  broadcast(c, { type: 'album', action: 'updated', actor: userId })
  return c.json({ ok: true, liked, likeCount: countRow?.total ?? 0 })
})

// 评论照片：登录用户可用，最多 200 字
photos.post('/:id/comments', requireAuth, async (c) => {
  const { id: userId, account } = c.get('user')
  const photoId = parseId(c.req.param('id'))
  const content = await readComment(c)

  const photo = await c.env.DB.prepare('SELECT id FROM photos WHERE id = ?')
    .bind(photoId)
    .first<{ id: number }>()
  if (!photo) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

  const profile = await c.env.DB.prepare(
    'SELECT nickname, avatar_key IS NOT NULL AS has_avatar FROM profiles WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ nickname: string | null; has_avatar: number }>()
  const name = profile?.nickname ?? account

  const row = await c.env.DB.prepare(
    `INSERT INTO photo_comments (photo_id, user_id, name, content)
     VALUES (?, ?, ?, ?)
     RETURNING id, content, created_at`,
  )
    .bind(photoId, userId, name, content)
    .first<{ id: number; content: string; created_at: string }>()

  if (!row) throw new ApiError(500, 'INTERNAL', '评论发布失败')
  broadcast(c, { type: 'album', action: 'updated', actor: userId })
  return c.json(
    {
      ok: true,
      comment: {
        id: row.id,
        name,
        content: row.content,
        createdAt: row.created_at,
        authorId: userId,
        author: account,
        avatarUrl: profile?.has_avatar ? `/api/v1/avatars/${userId}` : null,
      },
    },
    201,
  )
})

// 删除评论：仅评论作者本人可删
photos.delete('/:id/comments/:commentId', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const photoId = parseId(c.req.param('id'))
  const commentId = parseId(c.req.param('commentId'), '评论')

  const result = await c.env.DB.prepare(
    'DELETE FROM photo_comments WHERE id = ? AND photo_id = ? AND user_id = ?',
  )
    .bind(commentId, photoId, userId)
    .run()

  if (result.meta.changes === 0) {
    throw new ApiError(404, 'COMMENT_NOT_FOUND', '评论不存在或无权删除')
  }
  broadcast(c, { type: 'album', action: 'updated', actor: userId })
  return c.json({ ok: true })
})

// 删除照片：仅本人可删
photos.delete('/:id', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const photoId = parseId(c.req.param('id'))

  const owner = await c.env.DB.prepare(
    'SELECT storage_key FROM photos WHERE id = ? AND owner_id = ?',
  )
    .bind(photoId, userId)
    .first<{ storage_key: string | null }>()
  if (!owner) {
    throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在或无权删除')
  }

  await c.env.DB.prepare('DELETE FROM photos WHERE id = ? AND owner_id = ?')
    .bind(photoId, userId)
    .run()
  await c.env.DB.prepare('DELETE FROM photo_likes WHERE photo_id = ?').bind(photoId).run()
  await c.env.DB.prepare('DELETE FROM photo_comments WHERE photo_id = ?').bind(photoId).run()
  await deleteImages(c.env, [owner.storage_key])
  broadcast(c, { type: 'album', action: 'deleted', actor: userId })
  return c.json({ ok: true })
})

// 公开读取图片：游客浏览与下载都走这里
photos.get('/:id/file', async (c) => {
  const photoId = parseId(c.req.param('id'))
  const row = await c.env.DB.prepare('SELECT storage_key, content_mime FROM photos WHERE id = ?')
    .bind(photoId)
    .first<{ storage_key: string | null; content_mime: string | null }>()
  const bytes = await getImage(c.env, row?.storage_key ?? null)
  if (!bytes || !row?.content_mime) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

  const headers = new Headers({
    'content-type': row.content_mime,
    'cache-control': 'public, max-age=31536000, immutable',
  })
  return new Response(bytes, { headers })
})

function toPhotoDto(
  row: PhotoRow,
  liked = false,
  comments: PhotoCommentDto[] = [],
) {
  return {
    id: row.id,
    description: row.description,
    createdAt: row.created_at,
    ownerId: row.owner_id,
    owner: row.account,
    url: `/api/v1/photos/${row.id}/file`,
    likeCount: row.like_count ?? 0,
    liked,
    comments,
  }
}

// 批量查询当前用户喜欢过的照片 id，避免逐张查询
async function loadLikedIds(
  db: D1Database,
  photoIds: number[],
  viewerId?: number,
): Promise<Set<number>> {
  const liked = new Set<number>()
  if (!viewerId || photoIds.length === 0) return liked

  const placeholders = photoIds.map(() => '?').join(', ')
  const { results } = await db
    .prepare(
      `SELECT photo_id FROM photo_likes WHERE user_id = ? AND photo_id IN (${placeholders})`,
    )
    .bind(viewerId, ...photoIds)
    .all<{ photo_id: number }>()

  for (const r of results) liked.add(r.photo_id)
  return liked
}

function parseId(value: string, label = '照片'): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}编号不合法`)
  }
  return id
}

// 批量读取照片评论，按时间正序
async function loadComments(
  db: D1Database,
  photoIds: number[],
): Promise<Map<number, PhotoCommentDto[]>> {
  const map = new Map<number, PhotoCommentDto[]>()
  if (photoIds.length === 0) return map

  const placeholders = photoIds.map(() => '?').join(', ')
  const { results } = await db
    .prepare(
      `SELECT c.id, c.photo_id, c.user_id, c.name, c.content, c.created_at, u.account,
              p.avatar_key IS NOT NULL AS has_avatar
       FROM photo_comments c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN profiles p ON p.user_id = c.user_id
       WHERE c.photo_id IN (${placeholders})
       ORDER BY c.id ASC`,
    )
    .bind(...photoIds)
    .all<CommentRow>()

  for (const r of results) {
    const list = map.get(r.photo_id) ?? []
    list.push({
      id: r.id,
      name: r.name,
      content: r.content,
      createdAt: r.created_at,
      authorId: r.user_id,
      author: r.account,
      avatarUrl: r.has_avatar ? `/api/v1/avatars/${r.user_id}` : null,
    })
    map.set(r.photo_id, list)
  }
  return map
}

function normalizeDescription(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', '照片描述必须是字符串', { field: 'description' })
  }
  const description = value.trim()
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new ApiError(400, 'VALIDATION_ERROR', `照片描述不能超过 ${MAX_DESCRIPTION_LENGTH} 个字符`, {
      field: 'description',
    })
  }
  return description
}

async function readComment(c: Context<AppEnv>): Promise<string> {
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
    throw new ApiError(400, 'VALIDATION_ERROR', '评论内容必须是字符串', { field: 'content' })
  }
  const text = content.trim()
  if (!text) {
    throw new ApiError(400, 'VALIDATION_ERROR', '评论内容不能为空', { field: 'content' })
  }
  if (text.length > MAX_COMMENT_LENGTH) {
    throw new ApiError(400, 'VALIDATION_ERROR', `评论不能超过 ${MAX_COMMENT_LENGTH} 个字符`, {
      field: 'content',
    })
  }
  return text
}

async function readDescription(c: Context<AppEnv>): Promise<unknown> {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON')
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象')
  }
  return (body as { description?: unknown }).description
}

export default photos
