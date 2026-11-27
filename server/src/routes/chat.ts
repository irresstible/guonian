import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { requireAuth } from '../middleware/auth'

const chat = new Hono<AppEnv>()

const MAX_MESSAGE_LENGTH = 500

interface FriendRow {
  id: number
  account: string
  name: string
  unread: number
  last_id: number | null
  last_sender_id: number | null
  last_receiver_id: number | null
  last_content: string | null
  last_created_at: string | null
}

interface MessageRow {
  id: number
  sender_id: number
  receiver_id: number
  content: string
  created_at: string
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

// 好友列表：一次查询取出未读数与最后一条消息，避免逐个好友查询造成 N+1
chat.get('/friends', requireAuth, async (c) => {
  const { id: userId } = c.get('user')

  const { results } = await c.env.DB.prepare(
    `SELECT f.friend_id AS id, u.account,
            COALESCE(p.nickname, u.account) AS name,
            (SELECT COUNT(*) FROM messages x
             WHERE x.sender_id = f.friend_id AND x.receiver_id = f.user_id
               AND x.id > COALESCE(r.last_read_message_id, 0)) AS unread,
            m.id AS last_id, m.sender_id AS last_sender_id, m.receiver_id AS last_receiver_id,
            m.content AS last_content, m.created_at AS last_created_at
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

  const friends = results.map((row) => ({
    id: row.id,
    account: row.account,
    name: row.name,
    unread: row.unread ?? 0,
    lastMessage:
      row.last_id === null
        ? null
        : {
            id: row.last_id,
            senderId: row.last_sender_id ?? 0,
            receiverId: row.last_receiver_id ?? 0,
            content: row.last_content ?? '',
            createdAt: row.last_created_at ?? '',
          },
  }))

  return c.json({ ok: true, friends })
})

// 删除好友：双向解除关系，并清理双方消息与已读进度
chat.delete('/friends/:friendId', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const friendId = parseId(c.req.param('friendId'))
  if (friendId === userId) {
    throw new ApiError(400, 'VALIDATION_ERROR', '不能删除自己')
  }

  const friend = await findFriendship(c.env.DB, userId, friendId)
  if (!friend) throw new ApiError(404, 'FRIEND_NOT_FOUND', '好友关系不存在')

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM friendships WHERE user_id = ? AND friend_id = ?').bind(
      userId,
      friendId,
    ),
    c.env.DB.prepare('DELETE FROM friendships WHERE user_id = ? AND friend_id = ?').bind(
      friendId,
      userId,
    ),
    c.env.DB.prepare('DELETE FROM messages WHERE sender_id = ? AND receiver_id = ?').bind(
      userId,
      friendId,
    ),
    c.env.DB.prepare('DELETE FROM messages WHERE sender_id = ? AND receiver_id = ?').bind(
      friendId,
      userId,
    ),
    c.env.DB.prepare(
      'DELETE FROM conversation_reads WHERE (user_id = ? AND peer_id = ?) OR (user_id = ? AND peer_id = ?)',
    ).bind(userId, friendId, friendId, userId),
  ])

  return c.json({ ok: true })
})

// 会话消息：默认返回最近 200 条；带 since 时只返回该 id 之后的新消息（增量轮询）
chat.get('/friends/:friendId/messages', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const friendId = parseId(c.req.param('friendId'))

  if (!(await findFriendship(c.env.DB, userId, friendId))) {
    throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
  }

  const sinceParam = Number(c.req.query('since'))
  const since =
    Number.isInteger(sinceParam) && sinceParam >= 0 ? sinceParam : null

  const { results } =
    since === null
      ? await c.env.DB.prepare(
          `SELECT id, sender_id, receiver_id, content, created_at FROM (
             SELECT id, sender_id, receiver_id, content, created_at
             FROM messages
             WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
             ORDER BY id DESC LIMIT 200
           ) ORDER BY id ASC`,
        )
          .bind(userId, friendId, friendId, userId)
          .all<MessageRow>()
      : await c.env.DB.prepare(
          `SELECT id, sender_id, receiver_id, content, created_at
           FROM messages
           WHERE ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
             AND id > ?
           ORDER BY id ASC
           LIMIT 200`,
        )
          .bind(userId, friendId, friendId, userId, since)
          .all<MessageRow>()

  return c.json({ ok: true, messages: results.map(toMessageDto) })
})

// 发送消息：只有好友之间可以发送
chat.post('/friends/:friendId/messages', requireAuth, async (c) => {
  const { id: userId, account } = c.get('user')
  const friendId = parseId(c.req.param('friendId'))
  const content = await readContent(c)

  if (!(await findFriendship(c.env.DB, userId, friendId))) {
    throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
  }

  const row = await c.env.DB.prepare(
    `INSERT INTO messages (sender_id, receiver_id, content)
     VALUES (?, ?, ?)
     RETURNING id, sender_id, receiver_id, content, created_at`,
  )
    .bind(userId, friendId, content)
    .first<MessageRow>()

  if (!row) throw new ApiError(500, 'INTERNAL', '消息发送失败')
  return c.json({ ok: true, message: toMessageDto(row), senderAccount: account }, 201)
})

// 更新会话已读位置：只允许推进，不允许回退
chat.post('/friends/:friendId/read', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const friendId = parseId(c.req.param('friendId'))
  const lastMessageId = await readLastMessageId(c)

  if (!(await findFriendship(c.env.DB, userId, friendId))) {
    throw new ApiError(403, 'NOT_FRIENDS', '对方不是你的好友')
  }

  await c.env.DB.prepare(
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

  return c.json({ ok: true })
})

// 收到的好友申请：只返回待处理
chat.get('/friend-requests', requireAuth, async (c) => {
  const { id: userId } = c.get('user')

  const { results } = await c.env.DB.prepare(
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

  return c.json({ ok: true, requests: results.map(toRequestDto) })
})

// 发送好友申请：账号必须存在，且双方还不是好友
chat.post('/friend-requests', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const target = await readTargetAccount(c)

  const user = await c.env.DB.prepare(
    `SELECT u.id, u.account, COALESCE(p.nickname, u.account) AS name
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.account = ?`,
  )
    .bind(target)
    .first<{ id: number; account: string; name: string }>()

  if (!user) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '该账号未注册')
  if (user.id === userId) throw new ApiError(400, 'VALIDATION_ERROR', '不能添加自己为好友')
  if (await findFriendship(c.env.DB, userId, user.id)) {
    throw new ApiError(409, 'ALREADY_FRIENDS', '你们已经是好友了')
  }

  const reverse = await c.env.DB.prepare(
    `SELECT id FROM friend_requests
     WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'`,
  )
    .bind(user.id, userId)
    .first<{ id: number }>()
  if (reverse) {
    throw new ApiError(409, 'REQUEST_PENDING', '对方已向你发送申请，请在好友申请中处理')
  }

  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO friend_requests (from_user_id, to_user_id)
       VALUES (?, ?)
       RETURNING id, from_user_id, to_user_id, created_at`,
    )
      .bind(userId, user.id)
      .first<{ id: number; from_user_id: number; to_user_id: number; created_at: string }>()

    if (!row) throw new ApiError(500, 'INTERNAL', '好友申请发送失败')
    return c.json(
      {
        ok: true,
        request: {
          id: row.id,
          from: c.get('user').account,
          fromName: await getNickname(c.env.DB, userId, c.get('user').account),
          to: user.account,
          time: row.created_at,
        },
      },
      201,
    )
  } catch (error) {
    if (String(error).includes('UNIQUE')) {
      throw new ApiError(409, 'REQUEST_EXISTS', '已发送过申请，请等待对方同意')
    }
    throw error
  }
})

// 同意申请：双方各写入一条好友关系
chat.post('/friend-requests/:id/accept', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const requestId = parseId(c.req.param('id'))

  const request = await c.env.DB.prepare(
    `SELECT id, from_user_id, to_user_id FROM friend_requests
     WHERE id = ? AND to_user_id = ? AND status = 'pending'`,
  )
    .bind(requestId, userId)
    .first<{ id: number; from_user_id: number; to_user_id: number }>()

  if (!request) throw new ApiError(404, 'REQUEST_NOT_FOUND', '好友申请不存在或已处理')

  const now = new Date().toISOString()
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE friend_requests SET status = 'accepted', responded_at = ? WHERE id = ?`,
    ).bind(now, request.id),
    c.env.DB.prepare(
      'INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?, ?)',
    ).bind(request.to_user_id, request.from_user_id),
    c.env.DB.prepare(
      'INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?, ?)',
    ).bind(request.from_user_id, request.to_user_id),
  ])

  const friend = await c.env.DB.prepare(
    `SELECT u.id, u.account, COALESCE(p.nickname, u.account) AS name
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.id = ?`,
  )
    .bind(request.from_user_id)
    .first<{ id: number; account: string; name: string }>()

  return c.json({ ok: true, friend })
})

// 拒绝申请：只改状态，不建立好友关系
chat.post('/friend-requests/:id/reject', requireAuth, async (c) => {
  const { id: userId } = c.get('user')
  const requestId = parseId(c.req.param('id'))

  const result = await c.env.DB.prepare(
    `UPDATE friend_requests SET status = 'rejected', responded_at = ?
     WHERE id = ? AND to_user_id = ? AND status = 'pending'`,
  )
    .bind(new Date().toISOString(), requestId, userId)
    .run()

  if (result.meta.changes === 0) {
    throw new ApiError(404, 'REQUEST_NOT_FOUND', '好友申请不存在或已处理')
  }
  return c.json({ ok: true })
})

function toMessageDto(row: MessageRow) {
  return {
    id: row.id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    content: row.content,
    createdAt: row.created_at,
  }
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

async function findFriendship(db: D1Database, userId: number, friendId: number) {
  return db.prepare('SELECT 1 AS ok FROM friendships WHERE user_id = ? AND friend_id = ?')
    .bind(userId, friendId)
    .first<{ ok: number }>()
}

async function getNickname(db: D1Database, userId: number, fallback: string): Promise<string> {
  const row = await db.prepare('SELECT nickname FROM profiles WHERE user_id = ?')
    .bind(userId)
    .first<{ nickname: string }>()
  return row?.nickname ?? fallback
}

function parseId(value: string): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '编号不合法')
  }
  return id
}

async function readJson(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON')
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象')
  }
  return body as Record<string, unknown>
}

async function readContent(c: Context<AppEnv>): Promise<string> {
  const body = await readJson(c)
  const content = body.content
  if (typeof content !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', '消息内容必须是字符串', { field: 'content' })
  }
  const trimmed = content.trim()
  if (trimmed.length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '消息内容不能为空', { field: 'content' })
  }
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new ApiError(400, 'VALIDATION_ERROR', `消息不能超过 ${MAX_MESSAGE_LENGTH} 个字符`, {
      field: 'content',
    })
  }
  return trimmed
}

async function readLastMessageId(c: Context<AppEnv>): Promise<number> {
  const body = await readJson(c)
  const value = body.lastMessageId
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'lastMessageId 必须是非负整数')
  }
  return value
}

async function readTargetAccount(c: Context<AppEnv>): Promise<string> {
  const body = await readJson(c)
  const account = body.account
  if (typeof account !== 'string' || account.trim().length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请输入对方账号', { field: 'account' })
  }
  return account.trim().toLowerCase()
}

export default chat
