// 聊天：好友列表 / 会话消息 / 发送 / 撤回 / 回应 / 已读 / 搜索 / 置顶免打扰 / 正在输入 / 拍一拍 / 好友申请。
// （对应 Express 版 backend/src/routes/chat.ts；全部端点需登录，POST multipart 解析已由 AppModule 全局挂载 uploadAny）
import { Controller, Delete, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { APP_ENV, type AppEnv, type AuthUser } from '../../common/app-env'
import { ApiError } from '../../common/errors'
import { notify } from '../../common/notifications'
import { deleteImages, getImage, putImage } from '../../common/storage'
import { getUploadedFile, readJsonObject } from '../../common/http'
import { RequireAuth } from '../../common/auth.guard'

const MAX_MESSAGE_LENGTH = 500
// 单图上限 2MB：前端上传前会压缩，这里兜底校验
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
// 撤回时限：本人消息发出后 2 分钟内可撤回
const REVOKE_WINDOW_MS = 2 * 60 * 1000
// 拍一拍冷却：同一对好友 30 秒内只能拍一次
const NUDGE_COOLDOWN_MS = 30 * 1000
const SEARCH_LIMIT = 50
const MAX_REPLY_PREVIEW = 80
// 可用的消息回应，与前端保持一致
const REACTION_EMOJIS = ['❤️', '🎉', '👍', '🔥']
// 贴纸消息：内容就是表情本身，前端放大展示
const STICKERS = ['❤️', '😂', '🥳', '👍', '🎉', '🌸', '☕', '🌙']
const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
// @昵称：遇到空白或常见标点结束，避免把后续文字吞进昵称
const MENTION_PATTERN = /@([^\s@，。！？、,.!?]+)/g

interface FriendRow {
  id: number
  account: string
  name: string
  unread: number
  pinned: number
  muted: number
  last_read_id: number
  last_id: number | null
  last_sender_id: number | null
  last_receiver_id: number | null
  last_content: string | null
  last_created_at: string | null
  last_kind: string | null
  last_revoked_at: string | null
  last_image_key: string | null
}

interface MessageRow {
  id: number
  sender_id: number
  receiver_id: number
  content: string
  created_at: string
  reply_to_id: number | null
  revoked_at: string | null
  image_key: string | null
  image_mime: string | null
  kind: string
  client_id?: string | null
}

interface RequestRow {
  id: number
  from_user_id: number
  from_account: string
  from_name: string
  to_user_id: number
  to_account: string
  created_at: string
}

interface ReactionSummary {
  emoji: string
  count: number
  mine: boolean
}

interface ReactionRow {
  message_id: number
  emoji: string
  count: number
  mine: number
}

@Controller('api/v1')
@UseGuards(RequireAuth)
export class ChatController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  // 好友列表：一次查询取出未读数与最后一条消息，避免逐个好友查询造成 N+1
  @Get('friends')
  async listFriends(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user

    const { results } = await env.db
      .prepare(
        `SELECT f.friend_id AS id, u.account,
            COALESCE(p.nickname, u.account) AS name,
            f.pinned, f.muted,
            COALESCE(r.last_read_message_id, 0) AS last_read_id,
            (SELECT COUNT(*) FROM messages x
             WHERE x.sender_id = f.friend_id AND x.receiver_id = f.user_id
               AND x.id > COALESCE(r.last_read_message_id, 0)) AS unread,
            m.id AS last_id, m.sender_id AS last_sender_id, m.receiver_id AS last_receiver_id,
            m.content AS last_content, m.created_at AS last_created_at,
            m.kind AS last_kind, m.revoked_at AS last_revoked_at,
            m.image_key AS last_image_key
     FROM friendships f
     JOIN users u ON u.id = f.friend_id
     LEFT JOIN profiles p ON p.user_id = f.friend_id
     LEFT JOIN conversation_reads r ON r.user_id = f.user_id AND r.peer_id = f.friend_id
     LEFT JOIN messages m ON m.id = (
       SELECT m2.id FROM messages m2
       WHERE (m2.sender_id = f.user_id AND m2.receiver_id = f.friend_id)
          OR (m2.sender_id = f.friend_id AND m2.receiver_id = f.user_id)
       ORDER BY m2.id DESC LIMIT 1
     )
     WHERE f.user_id = ?
     ORDER BY f.created_at ASC`,
      )
      .bind(userId)
      .all<FriendRow>()

    // 最后一条消息的 @提及：会话列表用它展示「@我」提示
    const lastMentionMap = await loadMessageMentions(
      env,
      results.map((row) => row.last_id).filter((id): id is number => id !== null),
    )

    const friends = results.map((row) => ({
      id: row.id,
      account: row.account,
      name: row.name,
      unread: row.unread ?? 0,
      pinned: Boolean(row.pinned),
      muted: Boolean(row.muted),
      lastReadId: row.last_read_id ?? 0,
      lastMessage:
        row.last_id === null
          ? null
          : {
              id: row.last_id,
              senderId: row.last_sender_id ?? 0,
              receiverId: row.last_receiver_id ?? 0,
              content: row.last_content ?? '',
              kind: row.last_kind ?? 'text',
              revoked: Boolean(row.last_revoked_at),
              imageUrl:
                row.last_image_key && !row.last_revoked_at
                  ? `/api/v1/messages/${row.last_id}/image`
                  : null,
              createdAt: row.last_created_at ?? '',
              mentions: lastMentionMap.get(row.last_id) ?? [],
              reactions: [],
            },
    }))

    res.json({ ok: true, friends })
  }

  // 好友资料卡：仅好友可见，返回签名、成为好友时间与公开内容数量
  @Get('friends/:friendId/profile')
  async friendProfile(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const friendId = parseId(req.params.friendId)

    const row = await env.db
      .prepare(
        `SELECT u.id, u.account, u.created_at AS joined_at,
            COALESCE(p.nickname, u.account) AS name,
            p.signature, p.avatar_key IS NOT NULL AS has_avatar,
            f.created_at AS friend_since,
            (SELECT COUNT(*) FROM wishes w WHERE w.user_id = u.id) AS wish_count,
            (SELECT COUNT(*) FROM photos ph WHERE ph.owner_id = u.id) AS photo_count
     FROM friendships f
     JOIN users u ON u.id = f.friend_id
     LEFT JOIN profiles p ON p.user_id = f.friend_id
     WHERE f.user_id = ? AND f.friend_id = ?`,
      )
      .bind(userId, friendId)
      .first<{
        id: number
        account: string
        joined_at: string
        name: string
        signature: string | null
        has_avatar: number
        friend_since: string
        wish_count: number
        photo_count: number
      }>()

    if (!row) throw new ApiError(404, 'FRIEND_NOT_FOUND', '好友关系不存在')

    res.json({
      ok: true,
      profile: {
        id: row.id,
        account: row.account,
        name: row.name,
        signature: row.signature ?? '',
        avatarUrl: row.has_avatar ? `/api/v1/avatars/${row.id}` : null,
        friendSince: row.friend_since,
        joinedAt: row.joined_at,
        wishCount: row.wish_count ?? 0,
        photoCount: row.photo_count ?? 0,
      },
    })
  }

  // 删除好友：双向解除关系，并清理双方消息与已读进度
  @Delete('friends/:friendId')
  async deleteFriend(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const friendId = parseId(req.params.friendId)
    if (friendId === userId) {
      throw new ApiError(400, 'VALIDATION_ERROR', '不能删除自己')
    }

    const friend = await findFriendship(env, userId, friendId)
    if (!friend) throw new ApiError(404, 'FRIEND_NOT_FOUND', '好友关系不存在')

    // 会话里的图片存在存储层，先收集键值，删完消息后一并清理
    const imageRows = await env.db
      .prepare(
        `SELECT image_key FROM messages
     WHERE image_key IS NOT NULL
       AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`,
      )
      .bind(userId, friendId, friendId, userId)
      .all<{ image_key: string | null }>()
    const imageKeys = imageRows.results.map((row) => row.image_key)

    await env.db.batch([
      env.db
        .prepare('DELETE FROM friendships WHERE user_id = ? AND friend_id = ?')
        .bind(userId, friendId),
      env.db
        .prepare('DELETE FROM friendships WHERE user_id = ? AND friend_id = ?')
        .bind(friendId, userId),
      env.db.prepare(
        `DELETE FROM message_reactions WHERE message_id IN (
         SELECT id FROM messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
       )`,
      ).bind(userId, friendId, friendId, userId),
      env.db.prepare(
        `DELETE FROM message_mentions WHERE message_id IN (
         SELECT id FROM messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
       )`,
      ).bind(userId, friendId, friendId, userId),
      env.db
        .prepare('DELETE FROM messages WHERE sender_id = ? AND receiver_id = ?')
        .bind(userId, friendId),
      env.db
        .prepare('DELETE FROM messages WHERE sender_id = ? AND receiver_id = ?')
        .bind(friendId, userId),
      env.db
        .prepare(
          'DELETE FROM conversation_reads WHERE (user_id = ? AND peer_id = ?) OR (user_id = ? AND peer_id = ?)',
        )
        .bind(userId, friendId, friendId, userId),
    ])
    await deleteImages(env, imageKeys)

    env.broadcast({ type: 'friend', action: 'deleted', actor: userId, userIds: [friendId] })
    res.json({ ok: true })
  }

  // 会话消息：默认返回最近 200 条；since 用于增量轮询，before 用于向前翻历史
  @Get('friends/:friendId/messages')
  async listMessages(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const friendId = parseId(req.params.friendId)

    if (!(await findFriendship(env, userId, friendId))) {
      throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
    }

    const sinceParam = Number(req.query.since)
    const since = Number.isInteger(sinceParam) && sinceParam >= 0 ? sinceParam : null
    const beforeParam = Number(req.query.before)
    const before = Number.isInteger(beforeParam) && beforeParam > 0 ? beforeParam : null

    const HISTORY_PAGE_SIZE = 30
    let results: MessageRow[] = []
    let hasMore = false

    if (before !== null) {
      // 多取一条判断是否还有更早消息，再反转为正序返回
      const page = await env.db
        .prepare(
          `SELECT id, sender_id, receiver_id, content, created_at,
              reply_to_id, revoked_at, image_key, image_mime, kind, client_id
       FROM messages
       WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
         AND id < ?
       ORDER BY id DESC
       LIMIT ?`,
        )
        .bind(userId, friendId, friendId, userId, before, HISTORY_PAGE_SIZE + 1)
        .all<MessageRow>()
      hasMore = page.results.length > HISTORY_PAGE_SIZE
      results = page.results.slice(0, HISTORY_PAGE_SIZE).reverse()
    } else if (since === null) {
      const page = await env.db
        .prepare(
          `SELECT id, sender_id, receiver_id, content, created_at,
              reply_to_id, revoked_at, image_key, image_mime, kind, client_id
       FROM (
         SELECT id, sender_id, receiver_id, content, created_at,
                reply_to_id, revoked_at, image_key, image_mime, kind, client_id
         FROM messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY id DESC LIMIT 200
       ) ORDER BY id ASC`,
        )
        .bind(userId, friendId, friendId, userId)
        .all<MessageRow>()
      results = page.results
      hasMore = results.length === 200
    } else {
      const page = await env.db
        .prepare(
          `SELECT id, sender_id, receiver_id, content, created_at,
              reply_to_id, revoked_at, image_key, image_mime, kind, client_id
       FROM messages
       WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
         AND id > ?
       ORDER BY id ASC
       LIMIT 200`,
        )
        .bind(userId, friendId, friendId, userId, since)
        .all<MessageRow>()
      results = page.results
    }

    const messageIds = results.map((row) => row.id)
    const reactionMap = await loadReactions(env, messageIds, userId)
    const mentionMap = await loadMessageMentions(env, messageIds)
    const replyMap = await loadReplySummaries(
      env,
      results.map((row) => row.reply_to_id).filter((id): id is number => id !== null),
    )
    // 对方在这个会话里读到的位置：用于给我的消息标记「已读」
    const peerLastReadId = await loadPeerLastReadId(env, userId, friendId)
    res.json({
      ok: true,
      peerLastReadId,
      hasMore,
      messages: results.map((row) =>
        toMessageDto(row, {
          reactions: reactionMap.get(row.id) ?? [],
          mentions: mentionMap.get(row.id) ?? [],
          replyTo: row.reply_to_id ? (replyMap.get(row.reply_to_id) ?? null) : null,
          viewerId: userId,
          peerLastReadId,
        }),
      ),
    })
  }

  // 发送消息：只有好友之间可以发送；支持纯文本、引用、图片与贴纸
  // （multer 已由 AppModule 对全部 POST 路由全局挂载，JSON 与 multipart 双路径在 readMessageInput 内处理）
  @Post('friends/:friendId/messages')
  async sendMessage(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const friendId = parseId(req.params.friendId)

    if (!(await findFriendship(env, userId, friendId))) {
      throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
    }

    const input = readMessageInput(req)

    // 幂等：同一 clientId 已经入库时直接返回原消息，避免重试产生重复
    if (input.clientId) {
      const existing = await env.db
        .prepare(
          `SELECT id, sender_id, receiver_id, content, created_at,
              reply_to_id, revoked_at, image_key, image_mime, kind, client_id
       FROM messages WHERE sender_id = ? AND client_id = ?`,
        )
        .bind(userId, input.clientId)
        .first<MessageRow>()
      if (existing) {
        return void res.json({
          ok: true,
          message: toMessageDto(existing, { viewerId: userId }),
          senderAccount: account,
        })
      }
    }

    // 引用目标必须属于当前会话，否则拒绝发送
    if (input.replyToId !== null) {
      const target = await env.db
        .prepare('SELECT sender_id, receiver_id FROM messages WHERE id = ?')
        .bind(input.replyToId)
        .first<{ sender_id: number; receiver_id: number }>()
      const sameConversation =
        target &&
        ((target.sender_id === userId && target.receiver_id === friendId) ||
          (target.sender_id === friendId && target.receiver_id === userId))
      if (!sameConversation) {
        throw new ApiError(400, 'VALIDATION_ERROR', '引用的消息不存在', { field: 'replyToId' })
      }
    }

    const friendRow = await env.db
      .prepare(
        `SELECT COALESCE(p.nickname, u.account) AS name
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.id = ?`,
      )
      .bind(friendId)
      .first<{ name: string }>()
    // 一对一会话里只有对方可能被 @ 到
    const mentions = resolveMentions(input.content, friendRow?.name ?? '', friendId)

    let imageKey: string | null = null
    let imageMime: string | null = null
    if (input.image) {
      imageKey = await putImage(env, 'chat', input.image.buffer)
      imageMime = input.image.mimetype
    }

    const row = await env.db
      .prepare(
        `INSERT INTO messages (sender_id, receiver_id, content, reply_to_id, image_key, image_mime, kind, client_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, sender_id, receiver_id, content, created_at,
               reply_to_id, revoked_at, image_key, image_mime, kind, client_id`,
      )
      .bind(userId, friendId, input.content, input.replyToId, imageKey, imageMime, input.kind, input.clientId)
      .first<MessageRow>()

    if (!row) {
      await deleteImages(env, [imageKey])
      throw new ApiError(500, 'INTERNAL', '消息发送失败')
    }

    if (mentions.length > 0) {
      await env.db.batch(
        mentions.map((mentionId) =>
          env.db
            .prepare('INSERT OR IGNORE INTO message_mentions (message_id, user_id) VALUES (?, ?)')
            .bind(row.id, mentionId),
        ),
      )
    }

    const replyMap =
      input.replyToId !== null
        ? await loadReplySummaries(env, [input.replyToId])
        : new Map<number, ReplySummary>()
    const dto = toMessageDto(row, {
      mentions,
      replyTo: input.replyToId ? (replyMap.get(input.replyToId) ?? null) : null,
      viewerId: userId,
      peerLastReadId: 0,
    })
    env.broadcast({
      type: 'chat',
      action: 'created',
      actor: userId,
      userIds: [userId, friendId],
      data: { message: dto },
    })
    res.status(201).json({ ok: true, message: dto, senderAccount: account })
  }

  // 撤回消息：仅本人可撤回，且限发出后 2 分钟内；图片同时从存储删除
  @Delete('messages/:messageId')
  async revokeMessage(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const messageId = parseId(req.params.messageId)

    const message = await env.db
      .prepare(
        'SELECT sender_id, receiver_id, image_key, revoked_at, created_at FROM messages WHERE id = ?',
      )
      .bind(messageId)
      .first<{
        sender_id: number
        receiver_id: number
        image_key: string | null
        revoked_at: string | null
        created_at: string
      }>()

    if (!message) throw new ApiError(404, 'MESSAGE_NOT_FOUND', '消息不存在')
    if (message.sender_id !== userId) {
      throw new ApiError(403, 'FORBIDDEN', '只能撤回自己发送的消息')
    }
    if (message.revoked_at) {
      throw new ApiError(400, 'ALREADY_REVOKED', '消息已撤回')
    }
    if (Date.now() - new Date(message.created_at).getTime() > REVOKE_WINDOW_MS) {
      throw new ApiError(400, 'REVOKE_EXPIRED', '消息发出超过 2 分钟，无法撤回')
    }

    await env.db
      .prepare(
        `UPDATE messages
     SET revoked_at = ?, content = '', image_key = NULL, image_mime = NULL
     WHERE id = ?`,
      )
      .bind(new Date().toISOString(), messageId)
      .run()
    await env.db.prepare('DELETE FROM message_reactions WHERE message_id = ?').bind(messageId).run()
    await deleteImages(env, [message.image_key])

    env.broadcast({
      type: 'chat',
      action: 'revoked',
      actor: userId,
      userIds: [message.sender_id, message.receiver_id],
      data: { messageId },
    })
    res.json({ ok: true })
  }

  // 消息图片：仅会话双方可读取
  @Get('messages/:messageId/image')
  async messageImage(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const messageId = parseId(req.params.messageId)

    const row = await env.db
      .prepare(
        'SELECT sender_id, receiver_id, image_key, image_mime, revoked_at FROM messages WHERE id = ?',
      )
      .bind(messageId)
      .first<{
        sender_id: number
        receiver_id: number
        image_key: string | null
        image_mime: string | null
        revoked_at: string | null
      }>()

    if (!row || row.revoked_at) throw new ApiError(404, 'MESSAGE_NOT_FOUND', '消息不存在')
    if (row.sender_id !== userId && row.receiver_id !== userId) {
      throw new ApiError(403, 'FORBIDDEN', '无权查看这条消息的图片')
    }
    const bytes = await getImage(env, row.image_key)
    if (!bytes || !row.image_mime) throw new ApiError(404, 'MESSAGE_NOT_FOUND', '消息不存在')

    // 仅会话双方可读取，避免进入公共缓存
    res.set({
      'content-type': row.image_mime,
      'cache-control': 'private, max-age=31536000, immutable',
    })
    res.send(bytes)
  }

  // 消息回应：会话双方都能添加/取消表情，响应返回该消息的最新汇总
  @Post('messages/:messageId/reactions')
  async reactMessage(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const messageId = parseId(req.params.messageId)
    const emoji = readEmoji(req)

    const message = await env.db
      .prepare('SELECT sender_id, receiver_id, revoked_at FROM messages WHERE id = ?')
      .bind(messageId)
      .first<{ sender_id: number; receiver_id: number; revoked_at: string | null }>()

    if (!message) throw new ApiError(404, 'MESSAGE_NOT_FOUND', '消息不存在')
    if (message.sender_id !== userId && message.receiver_id !== userId) {
      throw new ApiError(403, 'FORBIDDEN', '无权回应这条消息')
    }
    // 已撤回的消息不开放回应：撤回时已清空全部回应，这里堵住重新添加的入口
    if (message.revoked_at) {
      throw new ApiError(400, 'MESSAGE_REVOKED', '消息已撤回，不能回应')
    }

    const existing = await env.db
      .prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .bind(messageId, userId, emoji)
      .first()

    if (existing) {
      await env.db
        .prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
        .bind(messageId, userId, emoji)
        .run()
    } else {
      await env.db
        .prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)')
        .bind(messageId, userId, emoji)
        .run()
    }

    const reactionMap = await loadReactions(env, [messageId], userId)
    // mine 标记因人而异：分别计算会话双方的最新汇总再推送
    const otherId = message.sender_id === userId ? message.receiver_id : message.sender_id
    const otherReactions = (await loadReactions(env, [messageId], otherId)).get(messageId) ?? []
    env.broadcast({
      type: 'chat',
      action: 'updated',
      actor: userId,
      userIds: [userId, otherId],
      data: {
        messageId,
        reactions: {
          [userId]: reactionMap.get(messageId) ?? [],
          [otherId]: otherReactions,
        },
      },
    })
    res.json({ ok: true, reactions: reactionMap.get(messageId) ?? [] })
  }

  // 更新会话已读位置：只允许推进，不允许回退
  @Post('friends/:friendId/read')
  async markRead(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const friendId = parseId(req.params.friendId)
    const lastMessageId = readLastMessageId(req)

    if (!(await findFriendship(env, userId, friendId))) {
      throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
    }

    const previous = await env.db
      .prepare('SELECT last_read_message_id FROM conversation_reads WHERE user_id = ? AND peer_id = ?')
      .bind(userId, friendId)
      .first<{ last_read_message_id: number }>()
    const previousId = previous?.last_read_message_id ?? 0

    await env.db
      .prepare(
        `INSERT INTO conversation_reads (user_id, peer_id, last_read_message_id, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, peer_id) DO UPDATE SET
       last_read_message_id = CASE
         WHEN excluded.last_read_message_id > conversation_reads.last_read_message_id
         THEN excluded.last_read_message_id
         ELSE conversation_reads.last_read_message_id
       END,
       updated_at = excluded.updated_at`,
      )
      .bind(userId, friendId, lastMessageId, new Date().toISOString())
      .run()

    // 已读位置推进时通知对方，让对方把自己发出的消息标记为已读
    if (lastMessageId > previousId) {
      env.broadcast({
        type: 'chat',
        action: 'read',
        actor: userId,
        userIds: [userId, friendId],
        data: { readerId: userId, peerId: friendId, lastReadMessageId: lastMessageId },
      })
    }

    res.json({ ok: true })
  }

  // 会话内搜索：仅未撤回的文字消息，最多返回 50 条
  @Get('friends/:friendId/search')
  async searchMessages(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const friendId = parseId(req.params.friendId)

    if (!(await findFriendship(env, userId, friendId))) {
      throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
    }

    const keyword = (String(req.query.q ?? '')).trim()
    if (!keyword) return void res.json({ ok: true, messages: [] })
    if (keyword.length > 50) {
      throw new ApiError(400, 'VALIDATION_ERROR', '搜索关键词不能超过 50 个字符')
    }

    // LIKE 通配符转义，避免用户输入 % / _ 变成全匹配
    const escaped = keyword.replace(/[\\%_]/g, (char) => `\\${char}`)
    const { results } = await env.db
      .prepare(
        `SELECT id, sender_id, receiver_id, content, created_at,
            reply_to_id, revoked_at, image_key, image_mime, kind
     FROM messages
     WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
       AND revoked_at IS NULL
       AND content LIKE ? ESCAPE '\\'
     ORDER BY id DESC
     LIMIT ${SEARCH_LIMIT}`,
      )
      .bind(userId, friendId, friendId, userId, `%${escaped}%`)
      .all<MessageRow>()

    res.json({
      ok: true,
      messages: results.map((row) => toMessageDto(row, { viewerId: userId })),
    })
  }

  // 会话置顶：切换状态，仅影响本人
  @Post('friends/:friendId/pin')
  async pinConversation(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    await toggleFriendSetting(env, user, req, res, 'pinned')
  }

  // 会话免打扰：切换状态，仅影响本人
  @Post('friends/:friendId/mute')
  async muteConversation(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    await toggleFriendSetting(env, user, req, res, 'muted')
  }

  // 正在输入：只广播给对方，不落库
  @Post('friends/:friendId/typing')
  async typing(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const friendId = parseId(req.params.friendId)

    if (!(await findFriendship(env, userId, friendId))) {
      throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
    }

    env.broadcast({
      type: 'chat',
      action: 'typing',
      actor: userId,
      userIds: [friendId],
      data: { fromId: userId },
    })
    res.json({ ok: true })
  }

  // 拍一拍：实时事件不落库，但冷却时间持久化到数据库，跨进程实例同样生效
  @Post('friends/:friendId/nudge')
  async nudge(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const friendId = parseId(req.params.friendId)

    if (!(await findFriendship(env, userId, friendId))) {
      throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
    }

    // 原子更新最近一次拍一拍时间：条件不满足说明仍在冷却期
    const now = Date.now()
    const result = await env.db
      .prepare(
        `INSERT INTO chat_nudges (sender_id, receiver_id, last_at) VALUES (?, ?, ?)
     ON CONFLICT(sender_id, receiver_id) DO UPDATE SET last_at = excluded.last_at
     WHERE chat_nudges.last_at <= ?`,
      )
      .bind(userId, friendId, now, now - NUDGE_COOLDOWN_MS)
      .run()

    if (result.meta.changes === 0) {
      const previous = await env.db
        .prepare('SELECT last_at FROM chat_nudges WHERE sender_id = ? AND receiver_id = ?')
        .bind(userId, friendId)
        .first<{ last_at: number }>()
      const wait = previous
        ? Math.max(1, Math.ceil((NUDGE_COOLDOWN_MS - (now - previous.last_at)) / 1000))
        : 1
      throw new ApiError(429, 'NUDGE_TOO_FREQUENT', `拍一拍太频繁，请 ${wait} 秒后再试`, {
        retryAfterSeconds: wait,
      })
    }

    env.broadcast({
      type: 'chat',
      action: 'nudge',
      actor: userId,
      userIds: [userId, friendId],
      data: { fromId: userId, at: Date.now() },
    })
    res.json({ ok: true })
  }

  // 收到的好友申请：只返回待处理
  @Get('friend-requests')
  async listFriendRequests(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user

    const { results } = await env.db
      .prepare(
        `SELECT r.id, r.from_user_id, fu.account AS from_account,
            COALESCE(fp.nickname, fu.account) AS from_name,
            r.to_user_id, tu.account AS to_account, r.created_at
     FROM friend_requests r
     JOIN users fu ON fu.id = r.from_user_id
     JOIN users tu ON tu.id = r.to_user_id
     LEFT JOIN profiles fp ON fp.user_id = r.from_user_id
     WHERE r.to_user_id = ? AND r.status = 'pending'
     ORDER BY r.id DESC`,
      )
      .bind(userId)
      .all<RequestRow>()

    res.json({ ok: true, requests: results.map(toRequestDto) })
  }

  // 发送好友申请：账号必须存在，且双方还不是好友
  @Post('friend-requests')
  async createFriendRequest(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const target = readTargetAccount(req)

    const targetUser = await env.db
      .prepare(
        `SELECT u.id, u.account, COALESCE(p.nickname, u.account) AS name
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.account = ?`,
      )
      .bind(target)
      .first<{ id: number; account: string; name: string }>()

    if (!targetUser) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '该账号未注册')
    if (targetUser.id === userId) throw new ApiError(400, 'VALIDATION_ERROR', '不能添加自己为好友')
    if (await findFriendship(env, userId, targetUser.id)) {
      throw new ApiError(409, 'ALREADY_FRIENDS', '你们已经是好友了')
    }

    const reverse = await env.db
      .prepare(
        `SELECT id FROM friend_requests
     WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'`,
      )
      .bind(targetUser.id, userId)
      .first<{ id: number }>()
    if (reverse) {
      throw new ApiError(409, 'REQUEST_PENDING', '对方已向你发送申请，请在好友申请中处理')
    }

    try {
      const fromName = await getNickname(env, userId, account)
      const row = await env.db
        .prepare(
          `INSERT INTO friend_requests (from_user_id, to_user_id)
       VALUES (?, ?)
       RETURNING id, from_user_id, to_user_id, created_at`,
        )
        .bind(userId, targetUser.id)
        .first<{ id: number; from_user_id: number; to_user_id: number; created_at: string }>()

      if (!row) throw new ApiError(500, 'INTERNAL', '好友申请发送失败')
      await notify(env, {
        userId: targetUser.id,
        actorId: userId,
        actorName: fromName,
        type: 'friend_request',
        targetType: 'friend_request',
        targetId: row.id,
        preview: '请求添加你为好友',
      })
      env.broadcast({ type: 'friend', action: 'created', actor: userId, userIds: [targetUser.id] })
      res.status(201).json({
        ok: true,
        request: {
          id: row.id,
          from: account,
          fromName,
          to: targetUser.account,
          time: row.created_at,
        },
      })
    } catch (error) {
      if (String(error).includes('UNIQUE')) {
        throw new ApiError(409, 'REQUEST_EXISTS', '已发送过申请，请等待对方同意')
      }
      throw error
    }
  }

  // 同意申请：双方各写入一条好友关系
  @Post('friend-requests/:id/accept')
  async acceptFriendRequest(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const requestId = parseId(req.params.id)

    const request = await env.db
      .prepare(
        `SELECT id, from_user_id, to_user_id FROM friend_requests
     WHERE id = ? AND to_user_id = ? AND status = 'pending'`,
      )
      .bind(requestId, userId)
      .first<{ id: number; from_user_id: number; to_user_id: number }>()

    if (!request) throw new ApiError(404, 'REQUEST_NOT_FOUND', '好友申请不存在或已处理')

    const now = new Date().toISOString()
    await env.db.batch([
      env.db
        .prepare(`UPDATE friend_requests SET status = 'accepted', responded_at = ? WHERE id = ?`)
        .bind(now, request.id),
      env.db
        .prepare('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?, ?)')
        .bind(request.to_user_id, request.from_user_id),
      env.db
        .prepare('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?, ?)')
        .bind(request.from_user_id, request.to_user_id),
    ])

    const friend = await env.db
      .prepare(
        `SELECT u.id, u.account, COALESCE(p.nickname, u.account) AS name
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.id = ?`,
      )
      .bind(request.from_user_id)
      .first<{ id: number; account: string; name: string }>()

    const actorName = await getNickname(env, userId, account)
    await notify(env, {
      userId: request.from_user_id,
      actorId: userId,
      actorName,
      type: 'friend_accept',
      targetType: 'friend',
      targetId: userId,
      preview: '同意了你的好友申请',
    })

    env.broadcast({
      type: 'friend',
      action: 'updated',
      actor: userId,
      userIds: [userId, request.from_user_id],
    })
    res.json({ ok: true, friend })
  }

  // 拒绝申请：只改状态，不建立好友关系
  @Post('friend-requests/:id/reject')
  async rejectFriendRequest(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const requestId = parseId(req.params.id)

    const result = await env.db
      .prepare(
        `UPDATE friend_requests SET status = 'rejected', responded_at = ?
     WHERE id = ? AND to_user_id = ? AND status = 'pending'`,
      )
      .bind(new Date().toISOString(), requestId, userId)
      .run()

    if (result.meta.changes === 0) {
      throw new ApiError(404, 'REQUEST_NOT_FOUND', '好友申请不存在或已处理')
    }
    res.json({ ok: true })
  }
}

interface ReplySummary {
  id: number
  senderId: number
  content: string
  kind: string
  revoked: boolean
  imageUrl: string | null
}

interface ReplyRow {
  id: number
  sender_id: number
  content: string
  revoked_at: string | null
  image_key: string | null
  kind: string
}

interface MessageExtra {
  reactions?: ReactionSummary[]
  mentions?: number[]
  replyTo?: ReplySummary | null
  viewerId?: number
  peerLastReadId?: number
}

function toMessageDto(row: MessageRow, extra: MessageExtra = {}) {
  const revoked = Boolean(row.revoked_at)
  const kind = row.kind || 'text'
  return {
    id: row.id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    content: revoked ? '' : row.content,
    kind,
    createdAt: row.created_at,
    revoked,
    imageUrl: !revoked && row.image_key ? `/api/v1/messages/${row.id}/image` : null,
    replyTo: extra.replyTo ?? null,
    mentions: extra.mentions ?? [],
    reactions: extra.reactions ?? [],
    clientId: row.client_id ?? null,
    // 只给自己的消息计算对方是否已读
    read:
      extra.viewerId !== undefined && row.sender_id === extra.viewerId
        ? row.id <= (extra.peerLastReadId ?? 0)
        : undefined,
  }
}

function toReplySummary(row: ReplyRow): ReplySummary {
  const revoked = Boolean(row.revoked_at)
  const kind = row.kind || 'text'
  const content = revoked ? '' : row.content
  return {
    id: row.id,
    senderId: row.sender_id,
    content: (kind === 'image' ? '[图片]' : content).slice(0, MAX_REPLY_PREVIEW),
    kind,
    revoked,
    imageUrl: !revoked && row.image_key ? `/api/v1/messages/${row.id}/image` : null,
  }
}

// 批量读取消息回应，返回每条消息的表情、数量与本人是否已回应
async function loadReactions(
  env: AppEnv,
  messageIds: number[],
  viewerId: number,
): Promise<Map<number, ReactionSummary[]>> {
  const map = new Map<number, ReactionSummary[]>()
  if (messageIds.length === 0) return map

  const placeholders = messageIds.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(
      `SELECT message_id, emoji, COUNT(*) AS count,
              MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
       FROM message_reactions
       WHERE message_id IN (${placeholders})
       GROUP BY message_id, emoji
       ORDER BY emoji`,
    )
    .bind(viewerId, ...messageIds)
    .all<ReactionRow>()

  for (const r of results) {
    const list = map.get(r.message_id) ?? []
    list.push({ emoji: r.emoji, count: r.count, mine: Boolean(r.mine) })
    map.set(r.message_id, list)
  }
  return map
}

// 批量读取消息的 @提及用户
async function loadMessageMentions(env: AppEnv, messageIds: number[]): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>()
  if (messageIds.length === 0) return map

  const placeholders = messageIds.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(`SELECT message_id, user_id FROM message_mentions WHERE message_id IN (${placeholders})`)
    .bind(...messageIds)
    .all<{ message_id: number; user_id: number }>()

  for (const row of results) {
    const list = map.get(row.message_id) ?? []
    list.push(row.user_id)
    map.set(row.message_id, list)
  }
  return map
}

// 批量读取被引用消息的摘要
async function loadReplySummaries(env: AppEnv, messageIds: number[]): Promise<Map<number, ReplySummary>> {
  const map = new Map<number, ReplySummary>()
  const unique = [...new Set(messageIds)]
  if (unique.length === 0) return map

  const placeholders = unique.map(() => '?').join(', ')
  const { results } = await env.db
    .prepare(`SELECT id, sender_id, content, revoked_at, image_key, kind FROM messages WHERE id IN (${placeholders})`)
    .bind(...unique)
    .all<ReplyRow>()

  for (const row of results) map.set(row.id, toReplySummary(row))
  return map
}

// 对方在这个会话里读到了哪条消息
async function loadPeerLastReadId(env: AppEnv, userId: number, peerId: number): Promise<number> {
  const row = await env.db
    .prepare('SELECT last_read_message_id FROM conversation_reads WHERE user_id = ? AND peer_id = ?')
    .bind(peerId, userId)
    .first<{ last_read_message_id: number }>()
  return row?.last_read_message_id ?? 0
}

interface UploadedImage {
  buffer: Buffer
  mimetype: string
  size: number
}

interface MessageInput {
  kind: 'text' | 'image' | 'sticker'
  content: string
  replyToId: number | null
  image: UploadedImage | null
  // 客户端幂等键：同一 clientId 重复提交时复用已入库消息
  clientId: string | null
}

// 兼容 JSON 与 multipart：图片/贴纸走表单，纯文本走 JSON
function readMessageInput(req: Parameters<typeof getUploadedFile>[0] & { body?: unknown }): MessageInput {
  const contentType = req.get('content-type') ?? ''

  if (contentType.includes('multipart/form-data')) {
    const body = (req.body ?? {}) as Record<string, unknown>

    const replyToId = parseOptionalId(body.replyToId)
    const clientId = parseClientId(body.clientId)
    const file = getUploadedFile(req, 'image')
    if (file) {
      if (file.size > MAX_IMAGE_BYTES) {
        throw new ApiError(400, 'VALIDATION_ERROR', '图片不能超过 2MB')
      }
      if (!IMAGE_TYPES[file.mimetype]) {
        throw new ApiError(400, 'VALIDATION_ERROR', '仅支持 JPG、PNG 或 WebP 图片')
      }
      const rawContent = body.content
      const content = typeof rawContent === 'string' ? rawContent.trim() : ''
      if (content.length > MAX_MESSAGE_LENGTH) {
        throw new ApiError(400, 'VALIDATION_ERROR', `消息不能超过 ${MAX_MESSAGE_LENGTH} 个字符`)
      }
      return { kind: 'image', content, replyToId, image: file, clientId }
    }

    const sticker = body.sticker
    if (typeof sticker === 'string' && sticker.trim()) {
      return toStickerInput(sticker.trim(), replyToId, clientId)
    }

    const rawContent = body.content
    return toTextInput(typeof rawContent === 'string' ? rawContent : '', replyToId, clientId)
  }

  const body = readJsonObject(req)
  const replyToId = parseOptionalId(body.replyToId)
  const clientId = parseClientId(body.clientId)
  if (typeof body.sticker === 'string' && body.sticker.trim()) {
    return toStickerInput(body.sticker.trim(), replyToId, clientId)
  }
  return toTextInput(typeof body.content === 'string' ? body.content : '', replyToId, clientId)
}

function toTextInput(raw: string, replyToId: number | null, clientId: string | null): MessageInput {
  const content = raw.trim()
  if (!content) {
    throw new ApiError(400, 'VALIDATION_ERROR', '消息内容不能为空', { field: 'content' })
  }
  if (content.length > MAX_MESSAGE_LENGTH) {
    throw new ApiError(400, 'VALIDATION_ERROR', `消息不能超过 ${MAX_MESSAGE_LENGTH} 个字符`, {
      field: 'content',
    })
  }
  return { kind: 'text', content, replyToId, image: null, clientId }
}

function toStickerInput(
  sticker: string,
  replyToId: number | null,
  clientId: string | null,
): MessageInput {
  if (!STICKERS.includes(sticker)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '该贴纸暂不支持', { field: 'sticker' })
  }
  return { kind: 'sticker', content: sticker, replyToId, image: null, clientId }
}

// clientId 由前端生成，限制长度避免被当作大字段滥用
function parseClientId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > 64) {
    throw new ApiError(400, 'VALIDATION_ERROR', '消息标识不合法', { field: 'clientId' })
  }
  return trimmed
}

function parseOptionalId(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const id = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '引用的消息不合法', { field: 'replyToId' })
  }
  return id
}

// 一对一会话只可能 @ 到对方，昵称匹配成功即记录提及
function resolveMentions(content: string, friendName: string, friendId: number): number[] {
  if (!content || !friendName) return []
  const names = new Set<string>()
  for (const match of content.matchAll(MENTION_PATTERN)) names.add(match[1])
  return names.has(friendName) ? [friendId] : []
}

// 切换会话置顶/免打扰，只改本人这一行
async function toggleFriendSetting(
  env: AppEnv,
  user: AuthUser,
  req: Request,
  res: Response,
  field: 'pinned' | 'muted',
) {
  const { id: userId } = user
  const friendId = parseId(req.params.friendId)

  const row = await env.db
    .prepare(`SELECT ${field} AS value FROM friendships WHERE user_id = ? AND friend_id = ?`)
    .bind(userId, friendId)
    .first<{ value: number }>()
  if (!row) throw new ApiError(404, 'FRIEND_NOT_FOUND', '好友关系不存在')

  const next = row.value ? 0 : 1
  await env.db
    .prepare(`UPDATE friendships SET ${field} = ? WHERE user_id = ? AND friend_id = ?`)
    .bind(next, userId, friendId)
    .run()

  return res.json({ ok: true, [field]: Boolean(next) })
}

function toRequestDto(row: RequestRow) {
  return {
    id: row.id,
    from: row.from_account,
    fromName: row.from_name,
    to: row.to_account,
    time: row.created_at,
  }
}

async function findFriendship(env: AppEnv, userId: number, friendId: number) {
  return env.db
    .prepare('SELECT 1 AS ok FROM friendships WHERE user_id = ? AND friend_id = ?')
    .bind(userId, friendId)
    .first<{ ok: number }>()
}

async function getNickname(env: AppEnv, userId: number, fallback: string): Promise<string> {
  const row = await env.db
    .prepare('SELECT nickname FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<{ nickname: string }>()
  return row?.nickname ?? fallback
}

function parseId(value: unknown): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '编号不合法')
  }
  return id
}

function readEmoji(req: Parameters<typeof readJsonObject>[0]): string {
  const body = readJsonObject(req)
  const emoji = body.emoji
  if (typeof emoji !== 'string' || !REACTION_EMOJIS.includes(emoji)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '不支持的表情回应', { field: 'emoji' })
  }
  return emoji
}

function readLastMessageId(req: Parameters<typeof readJsonObject>[0]): number {
  const body = readJsonObject(req)
  const value = body.lastMessageId
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'lastMessageId 必须是非负整数')
  }
  return value
}

function readTargetAccount(req: Parameters<typeof readJsonObject>[0]): string {
  const body = readJsonObject(req)
  const account = body.account
  if (typeof account !== 'string' || account.trim().length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请输入对方账号', { field: 'account' })
  }
  return account.trim().toLowerCase()
}
