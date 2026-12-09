// 相册路由：照片列表 / 上传 / 喜欢 / 评论 / 删除 / 图片读取（对应 Express 版 photos.ts）。
// 上传走 app.module.ts 全局挂载的 multer（uploadAny），文件统一用 getUploadedFile(req, field) 读取。
import { Controller, Delete, Get, Inject, Patch, Post, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { APP_ENV, type AppEnv, type AuthUser } from '../../common/app-env'
import { OptionalAuth, RequireAuth } from '../../common/auth.guard'
import { ApiError } from '../../common/errors'
import { getUploadedFile, queryParam, readJsonObject, setPublicCache } from '../../common/http'
import { notify } from '../../common/notifications'
import { deleteImages, getImage, putImage } from '../../common/storage'

const MAX_DESCRIPTION_LENGTH = 60
const MAX_COMMENT_LENGTH = 200
const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const MAX_THUMB_BYTES = 1024 * 1024
const DEFAULT_PAGE_SIZE = 24
const MAX_PAGE_SIZE = 48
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
  thumb_key?: string | null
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

@Controller('api/v1/photos')
export class PhotosController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  // 游客可读：相册列表（走公共缓存头）；登录用户额外返回自己的喜欢状态
  // 使用 id 游标分页，客户端只加载当前页，避免照片多时一次性返回全部数据
  @Get()
  @UseGuards(OptionalAuth)
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const viewer = req.user

    const rawLimit = Number(queryParam(req, 'limit'))
    const limit = Number.isInteger(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE
    const rawBefore = Number(queryParam(req, 'before'))
    const before = Number.isInteger(rawBefore) && rawBefore > 0 ? rawBefore : null

    const produce = async (): Promise<void> => {
      const { results } = before
        ? await env.db
            .prepare(
              `SELECT p.id, p.description, p.created_at, p.owner_id, p.thumb_key, u.account,
                  (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS like_count
           FROM photos p LEFT JOIN users u ON u.id = p.owner_id
           WHERE p.id < ?
           ORDER BY p.id DESC LIMIT ?`,
            )
            .bind(before, limit + 1)
            .all<PhotoRow>()
        : await env.db
            .prepare(
              `SELECT p.id, p.description, p.created_at, p.owner_id, p.thumb_key, u.account,
                  (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS like_count
           FROM photos p LEFT JOIN users u ON u.id = p.owner_id
           ORDER BY p.id DESC LIMIT ?`,
            )
            .bind(limit + 1)
            .all<PhotoRow>()

      const hasMore = results.length > limit
      const page = results.slice(0, limit)
      const totalRow = await env.db.prepare('SELECT COUNT(*) AS total FROM photos').first<{
        total: number
      }>()
      const likedIds = await loadLikedIds(
        env,
        page.map((r) => r.id),
        viewer?.id,
      )
      const commentMap = await loadComments(
        env,
        page.map((r) => r.id),
      )

      res.json({
        ok: true,
        photos: page.map((row) =>
          toPhotoDto(row, likedIds.has(row.id), commentMap.get(row.id) ?? []),
        ),
        hasMore,
        total: totalRow?.total ?? 0,
        nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
      })
    }

    // 登录响应包含个人喜欢状态，不能命中公共缓存
    if (viewer) return produce()
    setPublicCache(res)
    return produce()
  }

  // 我的照片：用户中心使用，返回当前账号上传的全部照片（上限 500 张）
  @Get('mine')
  @UseGuards(RequireAuth)
  async mine(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user

    const { results } = await env.db
      .prepare(
        `SELECT p.id, p.description, p.created_at, p.owner_id, p.thumb_key, u.account,
            (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS like_count
     FROM photos p LEFT JOIN users u ON u.id = p.owner_id
     WHERE p.owner_id = ?
     ORDER BY p.id DESC LIMIT 500`,
      )
      .bind(userId)
      .all<PhotoRow>()

    const likedIds = await loadLikedIds(
      env,
      results.map((r) => r.id),
      userId,
    )
    const commentMap = await loadComments(
      env,
      results.map((r) => r.id),
    )

    res.json({
      ok: true,
      photos: results.map((row) =>
        toPhotoDto(row, likedIds.has(row.id), commentMap.get(row.id) ?? []),
      ),
      total: results.length,
    })
  }

  // 上传照片：登录用户可用，图片二进制存本地文件存储，SQLite 只存键与 MIME
  @Post()
  @UseGuards(RequireAuth)
  async upload(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user

    const file = getUploadedFile(req, 'file')
    if (!file) {
      throw new ApiError(400, 'VALIDATION_ERROR', '请选择要上传的照片')
    }
    if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
      throw new ApiError(400, 'VALIDATION_ERROR', '照片大小需在 5MB 以内')
    }
    if (!PHOTO_TYPES[file.mimetype]) {
      throw new ApiError(400, 'VALIDATION_ERROR', '仅支持 JPG、PNG 或 WebP 图片')
    }
    const description = normalizeDescription(req.body.description)
    // 缩略图由客户端生成并随原图一起上传；老客户端不带 thumb 时降级使用原图
    const thumb = getUploadedFile(req, 'thumb')
    if (thumb) {
      if (thumb.size === 0 || thumb.size > MAX_THUMB_BYTES) {
        throw new ApiError(400, 'VALIDATION_ERROR', '缩略图大小需在 1MB 以内')
      }
      if (!PHOTO_TYPES[thumb.mimetype]) {
        throw new ApiError(400, 'VALIDATION_ERROR', '缩略图仅支持 JPG、PNG 或 WebP')
      }
    }

    const bytes = file.arrayBuffer()
    const storageKey = await putImage(env, 'photo', bytes)
    const thumbBytes = thumb ? thumb.arrayBuffer() : null
    const thumbKey = thumbBytes ? await putImage(env, 'photo-thumb', thumbBytes) : null
    const thumbMime = thumb ? thumb.mimetype : null
    const row = await env.db
      .prepare(
        `INSERT INTO photos (owner_id, storage_key, content_mime, thumb_key, thumb_mime, description)
     VALUES (?, ?, ?, ?, ?, ?)
     RETURNING id, description, created_at, owner_id, thumb_key`,
      )
      .bind(userId, storageKey, file.mimetype, thumbKey, thumbMime, description)
      .first<Omit<PhotoRow, 'account'>>()

    if (!row) {
      await deleteImages(env, [storageKey, thumbKey])
      throw new ApiError(500, 'INTERNAL', '照片保存失败')
    }
    env.broadcast({ type: 'album', action: 'created', actor: userId })
    res.status(201).json({ ok: true, photo: toPhotoDto({ ...row, account }, false, []) })
  }

  // 单张照片：通知与搜索的深链回跳使用；目标照片不在已加载分页时按 id 拉取
  @Get(':id')
  @UseGuards(OptionalAuth)
  async findOne(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const viewer = req.user
    const photoId = parseId(req.params.id)

    const row = await env.db
      .prepare(
        `SELECT p.id, p.description, p.created_at, p.owner_id, p.thumb_key, u.account,
            (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS like_count
     FROM photos p LEFT JOIN users u ON u.id = p.owner_id
     WHERE p.id = ?`,
      )
      .bind(photoId)
      .first<PhotoRow>()

    if (!row) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在或已被删除')

    const likedIds = await loadLikedIds(env, [photoId], viewer?.id)
    const commentMap = await loadComments(env, [photoId])
    res.json({
      ok: true,
      photo: toPhotoDto(row, likedIds.has(photoId), commentMap.get(photoId) ?? []),
    })
  }

  // 修改照片描述：仅本人可改
  @Patch(':id')
  @UseGuards(RequireAuth)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const photoId = parseId(req.params.id)
    const description = normalizeDescription(readDescription(req))

    const result = await env.db
      .prepare('UPDATE photos SET description = ? WHERE id = ? AND owner_id = ?')
      .bind(description, photoId, userId)
      .run()

    if (result.meta.changes === 0) {
      throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在或无权修改')
    }

    const row = await env.db
      .prepare(
        `SELECT p.id, p.description, p.created_at, p.owner_id, p.thumb_key, u.account,
            (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS like_count
     FROM photos p LEFT JOIN users u ON u.id = p.owner_id
     WHERE p.id = ?`,
      )
      .bind(photoId)
      .first<PhotoRow>()

    if (!row) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')
    env.broadcast({ type: 'album', action: 'updated', actor: userId })
    const liked = Boolean(
      await env.db
        .prepare('SELECT 1 FROM photo_likes WHERE photo_id = ? AND user_id = ?')
        .bind(photoId, userId)
        .first(),
    )
    const commentMap = await loadComments(env, [photoId])
    res.json({
      ok: true,
      photo: toPhotoDto(row, liked, commentMap.get(photoId) ?? []),
    })
  }

  // 喜欢照片：同一用户再次请求即取消
  @Post(':id/likes')
  @UseGuards(RequireAuth)
  async like(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const photoId = parseId(req.params.id)

    const photo = await env.db
      .prepare('SELECT id, owner_id FROM photos WHERE id = ?')
      .bind(photoId)
      .first<{ id: number; owner_id: number | null }>()
    if (!photo) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

    const existing = await env.db
      .prepare('SELECT 1 FROM photo_likes WHERE photo_id = ? AND user_id = ?')
      .bind(photoId, userId)
      .first()

    let liked: boolean
    if (existing) {
      await env.db
        .prepare('DELETE FROM photo_likes WHERE photo_id = ? AND user_id = ?')
        .bind(photoId, userId)
        .run()
      liked = false
    } else {
      await env.db
        .prepare('INSERT INTO photo_likes (photo_id, user_id) VALUES (?, ?)')
        .bind(photoId, userId)
        .run()
      liked = true
    }

    const countRow = await env.db
      .prepare('SELECT COUNT(*) AS total FROM photo_likes WHERE photo_id = ?')
      .bind(photoId)
      .first<{ total: number }>()

    // 只在新喜欢时通知照片作者，取消喜欢不打扰
    if (liked && photo.owner_id) {
      await notify(env, {
        userId: photo.owner_id,
        actorId: userId,
        actorName: account,
        type: 'photo_like',
        targetType: 'photo',
        targetId: photoId,
        preview: '赞了你的照片',
      })
    }

    env.broadcast({ type: 'album', action: 'updated', actor: userId })
    res.json({ ok: true, liked, likeCount: countRow?.total ?? 0 })
  }

  // 评论照片：登录用户可用，最多 200 字
  @Post(':id/comments')
  @UseGuards(RequireAuth)
  async comment(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const photoId = parseId(req.params.id)
    const content = readComment(req)

    const photo = await env.db
      .prepare('SELECT id, owner_id FROM photos WHERE id = ?')
      .bind(photoId)
      .first<{ id: number; owner_id: number | null }>()
    if (!photo) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

    const profile = await env.db
      .prepare('SELECT nickname, avatar_key IS NOT NULL AS has_avatar FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ nickname: string | null; has_avatar: number }>()
    const name = profile?.nickname ?? account

    const row = await env.db
      .prepare(
        `INSERT INTO photo_comments (photo_id, user_id, name, content)
     VALUES (?, ?, ?, ?)
     RETURNING id, content, created_at`,
      )
      .bind(photoId, userId, name, content)
      .first<{ id: number; content: string; created_at: string }>()

    if (!row) throw new ApiError(500, 'INTERNAL', '评论发布失败')

    if (photo.owner_id) {
      await notify(env, {
        userId: photo.owner_id,
        actorId: userId,
        actorName: name,
        type: 'photo_comment',
        targetType: 'photo',
        targetId: photoId,
        preview: content.slice(0, 60),
      })
    }

    env.broadcast({ type: 'album', action: 'updated', actor: userId })
    res.status(201).json({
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
    })
  }

  // 删除评论：仅评论作者本人可删
  @Delete(':id/comments/:commentId')
  @UseGuards(RequireAuth)
  async removeComment(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const photoId = parseId(req.params.id)
    const commentId = parseId(req.params.commentId, '评论')

    const result = await env.db
      .prepare('DELETE FROM photo_comments WHERE id = ? AND photo_id = ? AND user_id = ?')
      .bind(commentId, photoId, userId)
      .run()

    if (result.meta.changes === 0) {
      throw new ApiError(404, 'COMMENT_NOT_FOUND', '评论不存在或无权删除')
    }
    env.broadcast({ type: 'album', action: 'updated', actor: userId })
    res.json({ ok: true })
  }

  // 删除照片：仅本人可删
  @Delete(':id')
  @UseGuards(RequireAuth)
  async remove(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const photoId = parseId(req.params.id)

    const owner = await env.db
      .prepare('SELECT storage_key, thumb_key FROM photos WHERE id = ? AND owner_id = ?')
      .bind(photoId, userId)
      .first<{ storage_key: string | null; thumb_key: string | null }>()
    if (!owner) {
      throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在或无权删除')
    }

    await env.db.prepare('DELETE FROM photos WHERE id = ? AND owner_id = ?').bind(photoId, userId).run()
    await env.db.prepare('DELETE FROM photo_likes WHERE photo_id = ?').bind(photoId).run()
    await env.db.prepare('DELETE FROM photo_comments WHERE photo_id = ?').bind(photoId).run()
    await deleteImages(env, [owner.storage_key, owner.thumb_key])
    env.broadcast({ type: 'album', action: 'deleted', actor: userId })
    res.json({ ok: true })
  }

  // 缩略图：列表使用小图；历史照片没有缩略图时回退到原图
  @Get(':id/thumb')
  async thumb(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const photoId = parseId(req.params.id)
    const row = await env.db
      .prepare('SELECT storage_key, content_mime, thumb_key, thumb_mime FROM photos WHERE id = ?')
      .bind(photoId)
      .first<{
        storage_key: string | null
        content_mime: string | null
        thumb_key: string | null
        thumb_mime: string | null
      }>()

    const key = row?.thumb_key ?? row?.storage_key ?? null
    const mime = row?.thumb_key ? row.thumb_mime : row?.content_mime
    const bytes = await getImage(env, key)
    if (!bytes || !mime) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

    res
      .set({
        'content-type': mime,
        'cache-control': 'public, max-age=31536000, immutable',
      })
      .send(bytes)
  }

  // 公开读取图片：游客浏览与下载都走这里
  @Get(':id/file')
  async file(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const photoId = parseId(req.params.id)
    const row = await env.db
      .prepare('SELECT storage_key, content_mime FROM photos WHERE id = ?')
      .bind(photoId)
      .first<{ storage_key: string | null; content_mime: string | null }>()
    const bytes = await getImage(env, row?.storage_key ?? null)
    if (!bytes || !row?.content_mime) throw new ApiError(404, 'PHOTO_NOT_FOUND', '照片不存在')

    res
      .set({
        'content-type': row.content_mime,
        'cache-control': 'public, max-age=31536000, immutable',
      })
      .send(bytes)
  }
}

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
    thumbUrl: row.thumb_key ? `/api/v1/photos/${row.id}/thumb` : null,
    likeCount: row.like_count ?? 0,
    liked,
    comments,
  }
}

// 批量查询当前用户喜欢过的照片 id，避免逐张查询
async function loadLikedIds(
  env: AppEnv,
  photoIds: number[],
  viewerId?: number,
): Promise<Set<number>> {
  const liked = new Set<number>()
  if (!viewerId || photoIds.length === 0) return liked

  const placeholders = photoIds.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(
      `SELECT photo_id FROM photo_likes WHERE user_id = ? AND photo_id IN (${placeholders})`,
    )
    .bind(viewerId, ...photoIds)
    .all<{ photo_id: number }>()

  for (const r of results) liked.add(r.photo_id)
  return liked
}

function parseId(value: unknown, label = '照片'): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}编号不合法`)
  }
  return id
}

// 批量读取照片评论，按时间正序
async function loadComments(
  env: AppEnv,
  photoIds: number[],
): Promise<Map<number, PhotoCommentDto[]>> {
  const map = new Map<number, PhotoCommentDto[]>()
  if (photoIds.length === 0) return map

  const placeholders = photoIds.map(() => '?').join(', ')
  const { results } = await env.db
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

function readComment(req: Parameters<typeof readJsonObject>[0]): string {
  const body = readJsonObject(req)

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

function readDescription(req: Parameters<typeof readJsonObject>[0]): unknown {
  const body = readJsonObject(req)
  return (body as { description?: unknown }).description
}
