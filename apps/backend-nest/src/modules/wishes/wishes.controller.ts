// 祝福墙：列表 / 弹幕 / 发布 / 编辑 / 回复 / 回应 / 删除（对应 Express 版 wishes.ts）。
// 列表为游客可读（OptionalAuth + 公共缓存头），其余写操作一律要求登录。
import { Controller, Delete, Get, Inject, Patch, Post, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { APP_ENV, type AppEnv, type AuthUser } from '../../common/app-env'
import { ApiError } from '../../common/errors'
import { deleteImages, getImage, putImage } from '../../common/storage'
import { getUploadedFile, queryParam, readJsonObject, setPublicCache } from '../../common/http'
import { notify } from '../../common/notifications'
import { OptionalAuth, RequireAuth } from '../../common/auth.guard'

const MAX_CONTENT_LENGTH = 120
const MAX_REPLY_LENGTH = 120
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
// 动图附件：GIF/WebP 可播放动画，PNG/JPG 作为静态图兜底
const IMAGE_TYPES: Record<string, true> = {
  'image/gif': true,
  'image/webp': true,
  'image/png': true,
  'image/jpeg': true,
}
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100
// 可回应的表情：与前端按钮保持一致
const REACTIONS: Record<string, true> = {
  '❤️': true,
  '🎉': true,
  '👍': true,
  '🔥': true,
}

interface ReplyRow {
  id: number
  wish_id: number
  user_id: number
  name: string
  content: string
  created_at: string
  parent_id: number | null
  account: string | null
  has_avatar: number
  has_image: number
}

interface ReplyDto {
  id: number
  name: string
  content: string
  createdAt: string
  // 指向的楼层：null 表示根楼层；前端据此构建多层折叠树
  parentId: number | null
  author: string | null
  authorId: number
  avatarUrl: string | null
  imageUrl: string | null
  mentions: number[]
}

interface ReactionSummary {
  counts: Record<string, number>
  mine: string[]
}

// 一次性批量取回复，避免每条祝福都单独查一次
async function loadReplies(env: AppEnv, wishIds: number[]): Promise<Map<number, ReplyDto[]>> {
  const map = new Map<number, ReplyDto[]>()
  if (wishIds.length === 0) return map

  const placeholders = wishIds.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(
      `SELECT r.id, r.wish_id, r.user_id, r.name, r.content, r.created_at, r.parent_id,
              u.account, p.avatar_key IS NOT NULL AS has_avatar,
              r.image_key IS NOT NULL AS has_image
       FROM wish_replies r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN profiles p ON p.user_id = r.user_id
       WHERE r.wish_id IN (${placeholders})
       ORDER BY r.id ASC`,
    )
    .bind(...wishIds)
    .all<ReplyRow>()

  const mentionMap = await loadReplyMentions(
    env,
    results.map((r) => r.id),
  )
  for (const r of results) {
    const list = map.get(r.wish_id) ?? []
    list.push({
      id: r.id,
      name: r.name,
      content: r.content,
      createdAt: r.created_at,
      parentId: r.parent_id ?? null,
      author: r.account,
      authorId: r.user_id,
      avatarUrl: r.has_avatar ? `/api/v1/avatars/${r.user_id}` : null,
      imageUrl: r.has_image ? `/api/v1/wishes/${r.wish_id}/replies/${r.id}/image` : null,
      mentions: mentionMap.get(r.id) ?? [],
    })
    map.set(r.wish_id, list)
  }
  return map
}

// 批量取表情回应：每种表情的总数 + 当前用户已选的表情
async function loadReactions(
  env: AppEnv,
  wishIds: number[],
  viewerId?: number,
): Promise<Map<number, ReactionSummary>> {
  const map = new Map<number, ReactionSummary>()
  if (wishIds.length === 0) return map

  const placeholders = wishIds.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(
      `SELECT wish_id, reaction, COUNT(*) AS total
       FROM wish_reactions
       WHERE wish_id IN (${placeholders})
       GROUP BY wish_id, reaction`,
    )
    .bind(...wishIds)
    .all<{ wish_id: number; reaction: string; total: number }>()

  for (const r of results) {
    const item = map.get(r.wish_id) ?? { counts: {}, mine: [] }
    item.counts[r.reaction] = r.total
    map.set(r.wish_id, item)
  }

  if (viewerId) {
    const { results: mineRows } = await env.db
      .prepare(
        `SELECT wish_id, reaction FROM wish_reactions
         WHERE user_id = ? AND wish_id IN (${placeholders})`,
      )
      .bind(viewerId, ...wishIds)
      .all<{ wish_id: number; reaction: string }>()
    for (const r of mineRows) {
      const item = map.get(r.wish_id) ?? { counts: {}, mine: [] }
      item.mine.push(r.reaction)
      map.set(r.wish_id, item)
    }
  }

  return map
}

const MAX_MENTIONS = 10
// @昵称：遇到空白或常见标点结束，避免把后续文字吞进昵称
const MENTION_PATTERN = /@([^\s@，。！？、,.!?]+)/g

// 解析正文中的 @昵称，只保留当前用户的好友，忽略自己、重复项与未匹配的昵称
async function resolveMentionIds(env: AppEnv, authorId: number, content: string): Promise<number[]> {
  const names = new Set<string>()
  for (const match of content.matchAll(MENTION_PATTERN)) {
    const name = match[1]?.trim()
    if (name) names.add(name)
    if (names.size >= MAX_MENTIONS) break
  }
  if (names.size === 0) return []

  const placeholders = [...names].map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(
      `SELECT f.friend_id AS user_id
       FROM friendships f
       JOIN users u ON u.id = f.friend_id
       LEFT JOIN profiles p ON p.user_id = f.friend_id
       WHERE f.user_id = ? AND COALESCE(p.nickname, u.account) IN (${placeholders})`,
    )
    .bind(authorId, ...names)
    .all<{ user_id: number }>()

  const ids = new Set<number>()
  for (const r of results) {
    if (r.user_id !== authorId) ids.add(r.user_id)
  }
  return [...ids]
}

async function saveWishMentions(env: AppEnv, wishId: number, userIds: number[]) {
  if (userIds.length === 0) return
  await env.db.batch(
    userIds.map((userId) =>
      env.db
        .prepare('INSERT OR IGNORE INTO wish_mentions (wish_id, user_id) VALUES (?, ?)')
        .bind(wishId, userId),
    ),
  )
}

async function saveReplyMentions(env: AppEnv, replyId: number, userIds: number[]) {
  if (userIds.length === 0) return
  await env.db.batch(
    userIds.map((userId) =>
      env.db
        .prepare('INSERT OR IGNORE INTO wish_reply_mentions (reply_id, user_id) VALUES (?, ?)')
        .bind(replyId, userId),
    ),
  )
}

// 批量读取祝福的 @提及，返回被提及的用户 id
async function loadWishMentions(env: AppEnv, wishIds: number[]): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>()
  if (wishIds.length === 0) return map

  const placeholders = wishIds.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(`SELECT wish_id, user_id FROM wish_mentions WHERE wish_id IN (${placeholders})`)
    .bind(...wishIds)
    .all<{ wish_id: number; user_id: number }>()

  for (const r of results) {
    const list = map.get(r.wish_id) ?? []
    list.push(r.user_id)
    map.set(r.wish_id, list)
  }
  return map
}

// 批量读取回复的 @提及，返回被提及的用户 id
async function loadReplyMentions(env: AppEnv, replyIds: number[]): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>()
  if (replyIds.length === 0) return map

  const placeholders = replyIds.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(`SELECT reply_id, user_id FROM wish_reply_mentions WHERE reply_id IN (${placeholders})`)
    .bind(...replyIds)
    .all<{ reply_id: number; user_id: number }>()

  for (const r of results) {
    const list = map.get(r.reply_id) ?? []
    list.push(r.user_id)
    map.set(r.reply_id, list)
  }
  return map
}

@Controller('api/v1/wishes')
export class WishesController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  // 游客可读：支持「最新 / 最热」排序与分页；游客响应带公共缓存头，登录用户额外返回我的回应与本人标记
  @Get()
  @UseGuards(OptionalAuth)
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const viewer = req.user as AuthUser | undefined

    const produce = async (): Promise<void> => {
      const limit = clampNumber(queryParam(req, 'limit'), DEFAULT_LIMIT, 1, MAX_LIMIT)
      const offset = clampNumber(queryParam(req, 'offset'), 0, 0, Number.MAX_SAFE_INTEGER)
      const hot = queryParam(req, 'sort') === 'hot'
      // 最热：回复与表情回应的总量一起参与排序
      const orderBy = hot ? '(reply_count + reaction_count) DESC, w.id DESC' : 'w.id DESC'

      // 祝福总数：前端分页器需要，避免只能靠 hasMore 猜页数
      const countRow = await env.db.prepare('SELECT COUNT(*) AS total FROM wishes').first<{
        total: number
      }>()

      const { results } = await env.db
        .prepare(
          `SELECT w.id, w.name, w.content, w.created_at, w.user_id, w.is_anonymous,
              w.avatar_key IS NOT NULL AS has_avatar,
              w.image_key IS NOT NULL AS has_image, u.account,
              (SELECT COUNT(*) FROM wish_replies r WHERE r.wish_id = w.id) AS reply_count,
              (SELECT COUNT(*) FROM wish_reactions x WHERE x.wish_id = w.id) AS reaction_count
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
          is_anonymous: number
          has_avatar: number
          has_image: number
          account: string | null
          reply_count: number
          reaction_count: number
        }>()

      const replyMap = await loadReplies(env, results.map((r) => r.id))
      const reactionMap = await loadReactions(
        env,
        results.map((r) => r.id),
        viewer?.id,
      )
      const mentionMap = await loadWishMentions(
        env,
        results.map((r) => r.id),
      )

      res.json({
        ok: true,
        total: countRow?.total ?? 0,
        hasMore: results.length === limit,
        wishes: results.map((r) => {
          const anonymous = r.is_anonymous === 1
          const reactions = reactionMap.get(r.id) ?? { counts: {}, mine: [] }
          return {
            id: r.id,
            name: anonymous ? '匿名祝福' : r.name,
            content: r.content,
            createdAt: r.created_at,
            ownerId: anonymous ? null : r.user_id,
            owner: anonymous ? null : r.account,
            avatarUrl: !anonymous && r.has_avatar && r.user_id ? `/api/v1/wishes/${r.id}/avatar` : null,
            imageUrl: r.has_image ? `/api/v1/wishes/${r.id}/image` : null,
            isAnonymous: anonymous,
            mine: !!viewer && r.user_id === viewer.id,
            replyCount: r.reply_count,
            reactionCounts: reactions.counts,
            myReactions: reactions.mine,
            mentions: mentionMap.get(r.id) ?? [],
            replies: replyMap.get(r.id) ?? [],
          }
        }),
      })
    }

    // 登录用户的响应包含个人状态，不能命中公共缓存
    if (viewer) return produce()
    setPublicCache(res)
    return produce()
  }

  // 我发布的祝福：用户中心使用，不受分页影响
  @Get('mine')
  @UseGuards(RequireAuth)
  async mine(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user

    const { results } = await env.db
      .prepare(
        `SELECT w.id, w.name, w.content, w.created_at, w.user_id, w.is_anonymous,
            w.avatar_key IS NOT NULL AS has_avatar,
            w.image_key IS NOT NULL AS has_image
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
        is_anonymous: number
        has_avatar: number
        has_image: number
      }>()

    const replyMap = await loadReplies(env, results.map((r) => r.id))
    const reactionMap = await loadReactions(
      env,
      results.map((r) => r.id),
      userId,
    )
    const mentionMap = await loadWishMentions(
      env,
      results.map((r) => r.id),
    )
    res.json({
      ok: true,
      wishes: results.map((r) => {
        const anonymous = r.is_anonymous === 1
        const reactions = reactionMap.get(r.id) ?? { counts: {}, mine: [] }
        return {
          id: r.id,
          name: anonymous ? '匿名祝福' : r.name,
          content: r.content,
          createdAt: r.created_at,
          ownerId: r.user_id,
          owner: account,
          avatarUrl: !anonymous && r.has_avatar && r.user_id ? `/api/v1/wishes/${r.id}/avatar` : null,
          imageUrl: r.has_image ? `/api/v1/wishes/${r.id}/image` : null,
          isAnonymous: anonymous,
          mine: true,
          reactionCounts: reactions.counts,
          myReactions: reactions.mine,
          mentions: mentionMap.get(r.id) ?? [],
          replies: replyMap.get(r.id) ?? [],
        }
      }),
    })
  }

  // 祝福弹幕：轮询 id 大于 after 的新祝福；after 为 0 时只返回当前最大 id，避免回放历史
  @Get('danmaku')
  async danmaku(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const after = clampNumber(queryParam(req, 'after'), 0, 0, Number.MAX_SAFE_INTEGER)
    const latest = await env.db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM wishes').first<{
      id: number
    }>()
    const latestId = latest?.id ?? 0
    if (after <= 0) return void res.json({ ok: true, latestId, wishes: [] })

    const { results } = await env.db
      .prepare(
        `SELECT id, name, content, is_anonymous FROM wishes
     WHERE id > ?
     ORDER BY id ASC
     LIMIT 20`,
      )
      .bind(after)
      .all<{ id: number; name: string; content: string; is_anonymous: number }>()

    res.json({
      ok: true,
      latestId: results.length ? results[results.length - 1].id : Math.max(after, latestId),
      wishes: results.map((r) => ({
        id: r.id,
        name: r.is_anonymous === 1 ? '匿名祝福' : r.name,
        content: r.content,
      })),
    })
  }

  // 我发出的回复：用户中心「我的回复」页签使用
  @Get('replies/mine')
  @UseGuards(RequireAuth)
  async myReplies(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user

    const { results } = await env.db
      .prepare(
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

    res.json({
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
  }

  // 公开读取祝福的头像快照（不随用户改头像而变化）
  @Get(':id/avatar')
  async avatar(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const wishId = parseId(req.params.id)
    const row = await env.db
      .prepare('SELECT avatar_key, avatar_mime FROM wishes WHERE id = ?')
      .bind(wishId)
      .first<{ avatar_key: string | null; avatar_mime: string | null }>()
    const bytes = await getImage(env, row?.avatar_key ?? null)
    if (!bytes || !row?.avatar_mime) throw new ApiError(404, 'NOT_FOUND', '头像不存在')

    res.set({
      'content-type': row.avatar_mime,
      'cache-control': 'public, max-age=31536000, immutable',
    })
    res.send(bytes)
  }

  // 公开读取祝福附带的动图
  @Get(':id/image')
  async image(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const wishId = parseId(req.params.id)
    const row = await env.db
      .prepare('SELECT image_key, image_mime FROM wishes WHERE id = ?')
      .bind(wishId)
      .first<{ image_key: string | null; image_mime: string | null }>()
    const bytes = await getImage(env, row?.image_key ?? null)
    if (!bytes || !row?.image_mime) throw new ApiError(404, 'NOT_FOUND', '动图不存在')

    res.set({
      'content-type': row.image_mime,
      'cache-control': 'public, max-age=31536000, immutable',
    })
    res.send(bytes)
  }

  // 公开读取回复附带的动图
  @Get(':id/replies/:replyId/image')
  async replyImage(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const wishId = parseId(req.params.id)
    const replyId = parseId(req.params.replyId)
    const row = await env.db
      .prepare('SELECT image_key, image_mime FROM wish_replies WHERE id = ? AND wish_id = ?')
      .bind(replyId, wishId)
      .first<{ image_key: string | null; image_mime: string | null }>()
    const bytes = await getImage(env, row?.image_key ?? null)
    if (!bytes || !row?.image_mime) throw new ApiError(404, 'NOT_FOUND', '动图不存在')

    res.set({
      'content-type': row.image_mime,
      'cache-control': 'public, max-age=31536000, immutable',
    })
    res.send(bytes)
  }

  // 发布祝福：昵称与头像由服务端按当前资料生成快照；匿名发布不保存身份信息
  @Post()
  @UseGuards(RequireAuth)
  async create(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const { content, image, anonymous } = await readContentInput(req)
    const imageKey = image ? await putImage(env, 'wish', image.buffer) : null
    const imageMime = image?.mimetype ?? null

    const profile = await env.db
      .prepare('SELECT nickname, avatar_key, avatar_mime FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ nickname: string | null; avatar_key: string | null; avatar_mime: string | null }>()

    const name = anonymous ? '匿名祝福' : (profile?.nickname ?? account)
    // 头像快照：复制一份当前头像到独立键，保证后续改头像不影响历史祝福
    let avatarKey: string | null = null
    if (!anonymous && profile?.avatar_key && profile.avatar_mime) {
      const avatarBytes = await getImage(env, profile.avatar_key)
      if (avatarBytes) avatarKey = await putImage(env, 'wish-avatar', avatarBytes)
    }
    const avatarMime = anonymous ? null : (profile?.avatar_mime ?? null)
    const row = await env.db
      .prepare(
        `INSERT INTO wishes (user_id, name, avatar_key, avatar_mime, is_anonymous, content, image_key, image_mime)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, name, content, created_at, user_id`,
      )
      .bind(userId, name, avatarKey, avatarMime, anonymous ? 1 : 0, content, imageKey, imageMime)
      .first<{ id: number; name: string; content: string; created_at: string; user_id: number | null }>()

    if (!row) {
      await deleteImages(env, [imageKey, avatarKey])
      throw new ApiError(500, 'INTERNAL', '祝福发布失败')
    }
    const mentions = await resolveMentionIds(env, userId, content)
    await saveWishMentions(env, row.id, mentions)
    env.broadcast({ type: 'wish', action: 'created', actor: userId })
    const hasAvatar = Boolean(avatarKey)
    res.status(201).json({
      ok: true,
      wish: {
        id: row.id,
        name: row.name,
        content: row.content,
        createdAt: row.created_at,
        ownerId: anonymous ? null : row.user_id,
        owner: anonymous ? null : account,
        avatarUrl: hasAvatar ? `/api/v1/wishes/${row.id}/avatar` : null,
        imageUrl: imageMime ? `/api/v1/wishes/${row.id}/image` : null,
        isAnonymous: anonymous,
        mine: true,
        reactionCounts: {},
        myReactions: [],
        mentions,
        replies: [],
      },
    })
  }

  // 编辑祝福：仅本人可改
  @Patch(':id')
  @UseGuards(RequireAuth)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const wishId = parseId(req.params.id)
    const content = await readContent(req)

    const result = await env.db
      .prepare('UPDATE wishes SET content = ? WHERE id = ? AND user_id = ?')
      .bind(content, wishId, userId)
      .run()

    if (result.meta.changes === 0) {
      throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在或无权修改')
    }

    // 正文变更后重新解析 @提及，先清空旧记录再写入
    const mentions = await resolveMentionIds(env, userId, content)
    await env.db.prepare('DELETE FROM wish_mentions WHERE wish_id = ?').bind(wishId).run()
    await saveWishMentions(env, wishId, mentions)
    env.broadcast({ type: 'wish', action: 'updated', actor: userId })

    const row = await env.db
      .prepare(
        `SELECT w.id, w.name, w.content, w.created_at, w.user_id, w.is_anonymous,
            w.avatar_key IS NOT NULL AS has_avatar,
            w.image_key IS NOT NULL AS has_image, u.account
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
        is_anonymous: number
        has_avatar: number
        has_image: number
        account: string | null
      }>()

    if (!row) throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在')
    const anonymous = row.is_anonymous === 1
    const replyMap = await loadReplies(env, [wishId])
    const reactionMap = await loadReactions(env, [wishId], userId)
    const reactions = reactionMap.get(wishId) ?? { counts: {}, mine: [] }
    res.json({
      ok: true,
      wish: {
        id: row.id,
        name: anonymous ? '匿名祝福' : row.name,
        content: row.content,
        createdAt: row.created_at,
        ownerId: row.user_id,
        owner: row.account,
        avatarUrl: !anonymous && row.has_avatar && row.id ? `/api/v1/wishes/${row.id}/avatar` : null,
        imageUrl: row.has_image ? `/api/v1/wishes/${row.id}/image` : null,
        isAnonymous: anonymous,
        mine: true,
        reactionCounts: reactions.counts,
        myReactions: reactions.mine,
        mentions,
        replies: replyMap.get(wishId) ?? [],
      },
    })
  }

  // 回复祝福：登录后可回复他人发布的祝福，回复绑定当前账号
  @Post(':id/replies')
  @UseGuards(RequireAuth)
  async reply(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const wishId = parseId(req.params.id)
    const { content, image } = await readContentInput(req, MAX_REPLY_LENGTH, '回复内容')
    const imageKey = image ? await putImage(env, 'reply', image.buffer) : null
    const imageMime = image?.mimetype ?? null

    // 可选的 parent 楼层：必须是同一条祝福下的已有回复，否则当作根楼层拒绝
    const rawParentId = req.body?.parentId
    const parentId = rawParentId ? parseId(rawParentId) : null
    let parentChecked: number | null = null
    let parentAuthorId: number | null = null
    if (parentId) {
      const parent = await env.db
        .prepare('SELECT wish_id, user_id FROM wish_replies WHERE id = ?')
        .bind(parentId)
        .first<{ wish_id: number; user_id: number }>()
      if (!parent || parent.wish_id !== wishId) {
        await deleteImages(env, [imageKey])
        throw new ApiError(400, 'REPLY_PARENT_INVALID', '要回复的楼层不存在或已撤回')
      }
      parentChecked = parentId
      parentAuthorId = parent.user_id
    }

    // 只校验祝福存在；发布者本人也可以回复自己帖子下的回复，方便接龙互动
    const wish = await env.db
      .prepare('SELECT id, user_id FROM wishes WHERE id = ?')
      .bind(wishId)
      .first<{ id: number; user_id: number }>()
    if (!wish) {
      await deleteImages(env, [imageKey])
      throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在')
    }

    const profile = await env.db
      .prepare('SELECT nickname, avatar_key IS NOT NULL AS has_avatar FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ nickname: string | null; has_avatar: number }>()

    const name = profile?.nickname ?? account
    const row = await env.db
      .prepare(
        `INSERT INTO wish_replies (wish_id, user_id, name, content, parent_id, image_key, image_mime)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     RETURNING id, name, content, created_at`,
      )
      .bind(wishId, userId, name, content, parentChecked, imageKey, imageMime)
      .first<{ id: number; name: string; content: string; created_at: string }>()

    if (!row) {
      await deleteImages(env, [imageKey])
      throw new ApiError(500, 'INTERNAL', '回复发布失败')
    }
    const mentions = await resolveMentionIds(env, userId, content)
    await saveReplyMentions(env, row.id, mentions)

    // 通知祝福作者、被回复楼层作者与被 @ 的用户；自己触发时不通知
    const preview = content ? content.slice(0, 60) : '[图片]'
    const recipients = new Set<number>()
    if (wish.user_id !== userId) recipients.add(wish.user_id)
    if (parentAuthorId && parentAuthorId !== userId) recipients.add(parentAuthorId)
    for (const mentionId of mentions) {
      if (mentionId !== userId) recipients.add(mentionId)
    }
    await Promise.all(
      [...recipients].map((recipientId) =>
        notify(env, {
          userId: recipientId,
          actorId: userId,
          actorName: name,
          type: mentions.includes(recipientId) ? 'wish_mention' : 'wish_reply',
          targetType: 'wish',
          targetId: wishId,
          preview,
        }),
      ),
    )

    env.broadcast({ type: 'wish', action: 'updated', actor: userId })
    res.status(201).json({
      ok: true,
      reply: {
        id: row.id,
        name: row.name,
        content: row.content,
        createdAt: row.created_at,
        author: account,
        authorId: userId,
        avatarUrl: profile?.has_avatar ? `/api/v1/avatars/${userId}` : null,
        imageUrl: imageMime ? `/api/v1/wishes/${wishId}/replies/${row.id}/image` : null,
        mentions,
      },
    })
  }

  // 撤回回复：仅回复作者本人可撤回
  @Delete(':id/replies/:replyId')
  @UseGuards(RequireAuth)
  async revokeReply(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const wishId = parseId(req.params.id)
    const replyId = parseId(req.params.replyId)

    const reply = await env.db
      .prepare('SELECT image_key FROM wish_replies WHERE id = ? AND wish_id = ? AND user_id = ?')
      .bind(replyId, wishId, userId)
      .first<{ image_key: string | null }>()
    if (!reply) {
      throw new ApiError(404, 'REPLY_NOT_FOUND', '回复不存在或无权撤回')
    }
    await env.db
      .prepare('DELETE FROM wish_replies WHERE id = ? AND wish_id = ? AND user_id = ?')
      .bind(replyId, wishId, userId)
      .run()
    await env.db.prepare('DELETE FROM wish_reply_mentions WHERE reply_id = ?').bind(replyId).run()
    await deleteImages(env, [reply.image_key])
    env.broadcast({ type: 'wish', action: 'updated', actor: userId })
    res.json({ ok: true })
  }

  // 表情回应：同一用户对同一条祝福的每种表情只能回应一次，再次请求即取消
  @Post(':id/reactions')
  @UseGuards(RequireAuth)
  async react(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const wishId = parseId(req.params.id)

    const body = readJsonObject(req)
    const reaction = (body as { reaction?: unknown } | null)?.reaction
    if (typeof reaction !== 'string' || !REACTIONS[reaction]) {
      throw new ApiError(400, 'VALIDATION_ERROR', '不支持的表情回应', { field: 'reaction' })
    }

    const wish = await env.db
      .prepare('SELECT id, user_id FROM wishes WHERE id = ?')
      .bind(wishId)
      .first<{ id: number; user_id: number }>()
    if (!wish) throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在')

    const existing = await env.db
      .prepare('SELECT 1 FROM wish_reactions WHERE wish_id = ? AND user_id = ? AND reaction = ?')
      .bind(wishId, userId, reaction)
      .first()

    let reacted: boolean
    if (existing) {
      await env.db
        .prepare('DELETE FROM wish_reactions WHERE wish_id = ? AND user_id = ? AND reaction = ?')
        .bind(wishId, userId, reaction)
        .run()
      reacted = false
    } else {
      await env.db
        .prepare('INSERT INTO wish_reactions (wish_id, user_id, reaction) VALUES (?, ?, ?)')
        .bind(wishId, userId, reaction)
        .run()
      reacted = true
    }

    const { results } = await env.db
      .prepare('SELECT reaction, COUNT(*) AS total FROM wish_reactions WHERE wish_id = ? GROUP BY reaction')
      .bind(wishId)
      .all<{ reaction: string; total: number }>()
    const counts: Record<string, number> = {}
    for (const r of results) counts[r.reaction] = r.total

    // 只在新增回应时通知作者，取消回应不打扰
    if (reacted) {
      await notify(env, {
        userId: wish.user_id,
        actorId: userId,
        actorName: account,
        type: 'wish_reaction',
        targetType: 'wish',
        targetId: wishId,
        preview: `回应了 ${reaction}`,
      })
    }

    env.broadcast({ type: 'wish', action: 'updated', actor: userId })
    res.json({ ok: true, reacted, reaction, counts })
  }

  // 删除祝福：仅本人可删
  @Delete(':id')
  @UseGuards(RequireAuth)
  async remove(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const wishId = parseId(req.params.id)

    // 先按发布者校验并取出需清理的图片键，再删除数据
    const owned = await env.db
      .prepare('SELECT avatar_key, image_key FROM wishes WHERE id = ? AND user_id = ?')
      .bind(wishId, userId)
      .first<{ avatar_key: string | null; image_key: string | null }>()
    if (!owned) {
      throw new ApiError(404, 'WISH_NOT_FOUND', '祝福不存在或无权删除')
    }
    const { results: replyImages } = await env.db
      .prepare('SELECT image_key FROM wish_replies WHERE wish_id = ?')
      .bind(wishId)
      .all<{ image_key: string | null }>()

    await env.db.prepare('DELETE FROM wishes WHERE id = ? AND user_id = ?').bind(wishId, userId).run()
    await env.db.prepare('DELETE FROM wish_reactions WHERE wish_id = ?').bind(wishId).run()
    await env.db
      .prepare(
        'DELETE FROM wish_reply_mentions WHERE reply_id IN (SELECT id FROM wish_replies WHERE wish_id = ?)',
      )
      .bind(wishId)
      .run()
    await env.db.prepare('DELETE FROM wish_replies WHERE wish_id = ?').bind(wishId).run()
    await env.db.prepare('DELETE FROM wish_mentions WHERE wish_id = ?').bind(wishId).run()
    await deleteImages(env, [owned.avatar_key, owned.image_key, ...replyImages.map((r) => r.image_key)])
    env.broadcast({ type: 'wish', action: 'deleted', actor: userId })
    res.json({ ok: true })
  }
}

function clampNumber(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.trunc(parsed), min), max)
}

function parseId(value: unknown): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '祝福编号不合法')
  }
  return id
}

function validateContent(value: unknown, maxLength: number, label: string): string {
  if (typeof value !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}必须是字符串`, { field: 'content' })
  }
  const trimmed = value.trim()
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

async function readContent(
  req: Parameters<typeof readJsonObject>[0],
  maxLength = MAX_CONTENT_LENGTH,
  label = '祝福内容',
): Promise<string> {
  const body = readJsonObject(req)
  return validateContent((body as { content?: unknown }).content, maxLength, label)
}

function isMultipartRequest(req: { get(header: string): string | undefined }): boolean {
  return (req.get('content-type') ?? '').includes('multipart/form-data')
}

// 读取发布内容：兼容 JSON（纯文字）与 multipart（文字 + 可选动图 + 匿名标记）
async function readContentInput(
  req: Parameters<typeof readJsonObject>[0] & Parameters<typeof getUploadedFile>[0],
  maxLength = MAX_CONTENT_LENGTH,
  label = '祝福内容',
): Promise<{ content: string; image: ReturnType<typeof getUploadedFile>; anonymous: boolean }> {
  if (!isMultipartRequest(req)) {
    const body = readJsonObject(req)
    return {
      content: validateContent((body as { content?: unknown }).content, maxLength, label),
      image: null,
      anonymous: (body as { anonymous?: unknown }).anonymous === true,
    }
  }

  const raw = req.body?.content
  const content = typeof raw === 'string' ? raw.trim() : ''
  if (content.length > maxLength) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}不能超过 ${maxLength} 个字符`, {
      field: 'content',
    })
  }

  const file = getUploadedFile(req, 'image')
  let image: ReturnType<typeof getUploadedFile> = null
  if (file) {
    if (file.size > MAX_IMAGE_BYTES) {
      throw new ApiError(400, 'VALIDATION_ERROR', '动图需在 2MB 以内', { field: 'image' })
    }
    if (!IMAGE_TYPES[file.mimetype]) {
      throw new ApiError(400, 'VALIDATION_ERROR', '仅支持 GIF、WebP、PNG 或 JPG 图片', {
        field: 'image',
      })
    }
    image = file
  }

  // 文字和动图至少要有一个
  if (!content && !image) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label}不能为空`, { field: 'content' })
  }
  const anonymous = req.body?.anonymous === '1' || req.body?.anonymous === 'true'
  return { content, image, anonymous }
}
