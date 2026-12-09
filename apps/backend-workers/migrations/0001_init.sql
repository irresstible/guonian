-- 0001_init.sql
-- 初始表结构：账号、资料、刷新令牌、愿望墙、相册、好友、聊天、已读进度
-- 时间统一存 ISO8601 UTC 字符串，便于前端直接展示与排序

-- 账号：只存登录凭据与安全状态；展示资料在 profiles
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 210000,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 资料：昵称、签名、头像（BLOB 直接存 D1）
CREATE TABLE profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  nickname TEXT NOT NULL,
  signature TEXT NOT NULL DEFAULT '',
  avatar_bytes BLOB,
  avatar_mime TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 刷新令牌：只存哈希，支持吊销与轮换
CREATE TABLE refresh_tokens (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);

-- 祝福许愿墙：游客可浏览；name + avatar_snapshot 为发布时头像快照（后续改头像不回溯）
CREATE TABLE wishes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  avatar_snapshot BLOB,
  avatar_mime TEXT,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_wishes_created ON wishes (created_at DESC);

-- 相册：图片直接存 D1 BLOB；游客可浏览下载，仅 owner 可改删
CREATE TABLE photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  content_bytes BLOB NOT NULL,
  content_mime TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_photos_created ON photos (created_at DESC);
CREATE INDEX idx_photos_owner ON photos (owner_id);

-- 好友申请：需要对方同意；同一对用户只允许一条待处理申请
CREATE TABLE friend_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  responded_at TEXT,
  CHECK (from_user_id <> to_user_id)
);

CREATE UNIQUE INDEX idx_friend_requests_pending
  ON friend_requests (from_user_id, to_user_id)
  WHERE status = 'pending';

CREATE INDEX idx_friend_requests_to
  ON friend_requests (to_user_id, status, created_at DESC);

-- 好友关系：双向各存一行，删除时两行一起删，保证双方一致
CREATE TABLE friendships (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  friend_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, friend_id),
  CHECK (user_id <> friend_id)
);

CREATE INDEX idx_friendships_friend ON friendships (friend_id);

-- 聊天消息：一个好友会话 = 双方之间的双向消息
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  receiver_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (sender_id <> receiver_id)
);

CREATE INDEX idx_messages_pair ON messages (sender_id, receiver_id, created_at);
CREATE INDEX idx_messages_inbox ON messages (receiver_id, created_at DESC);

-- 会话已读进度：记录某用户在某个好友会话里读到的最后一条消息
CREATE TABLE conversation_reads (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  peer_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  last_read_message_id INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, peer_id),
  CHECK (user_id <> peer_id)
);
