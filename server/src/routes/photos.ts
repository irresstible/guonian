import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { blobToBytes } from '../lib/db'
import { cachedJson } from '../lib/cache'
import { requireAuth } from '../middleware/auth'

const photos = new Hono<AppEnv>()

const MAX_DESCRIPTION_LENGTH = 60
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
}

// 游客可读：相册列表（走边缘缓存，弱网下更快）
photos.get('/', async (c) =>
  cachedJson(c, async () => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.id, p.description, p.created_at, p.owner_id, u.account
       FROM photos p LEFT JOIN users u ON u.id = p.owner_id
       ORDER BY p.id DESC`,
    ).all<PhotoRow>()

    return c.json({ ok: true, photos: results.map(toPhotoDto) })
  }),
)

// 上传照片：登录用户可用，图片 BLOB 直接存 D1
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
  const row = await c.env.DB.prepare(
    `INSERT INTO photos (owner_id, content_bytes, content_mime, description)
     VALUES (?, ?, ?, ?)
     RETURNING id, description, created_at, owner_id`,
  )
    .bind(userId, bytes, file.type, description)
    .first<Omit<PhotoRow, 'account'>>()

  if (!row) throw new ApiError(500, 'INTERNAL', '照片保存失败')
  return c.json({ ok: true, photo: toPhotoDto({ ...row, account }) }, 201)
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
    `SELECT p.id, p.description, p.created_at, p.owner_id, u.account
     FROM photos p LEFT JOIN users u ON u.id = p.owner_id
     WHERE p.id = ?`,
  )
    .bind(photoId)
    .first<PhotoRow>()

  if (!row) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')
  return c.json({ ok: true, photo: toPhotoDto(row) })
})

// 删除照片：仅本人可删
photos.delete('/:id', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const photoId = parseId(c.req.param('id'))

  const result = await c.env.DB.prepare(
    'DELETE FROM photos WHERE id = ? AND owner_id = ?',
  )
    .bind(photoId, userId)
    .run()

  if (result.meta.changes === 0) {
    throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在或无权删除')
  }
  return c.json({ ok: true })
})

// 公开读取图片：游客浏览与下载都走这里
photos.get('/:id/file', async (c) => {
  const photoId = parseId(c.req.param('id'))
  const row = await c.env.DB.prepare('SELECT content_bytes, content_mime FROM photos WHERE id = ?')
    .bind(photoId)
    .first<{ content_bytes: unknown; content_mime: string | null }>()
  if (!row?.content_bytes || !row.content_mime) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

  const headers = new Headers({
    'content-type': row.content_mime,
    'cache-control': 'public, max-age=31536000, immutable',
  })
  return new Response(blobToBytes(row.content_bytes), { headers })
})

function toPhotoDto(row: PhotoRow) {
  return {
    id: row.id,
    description: row.description,
    createdAt: row.created_at,
    ownerId: row.owner_id,
    owner: row.account,
    url: `/api/v1/photos/${row.id}/file`,
  }
}

function parseId(value: string): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '照片编号不合法')
  }
  return id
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
