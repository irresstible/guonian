-- 0015_chat_interactions.sql
-- 聊天互动：引用回复、消息撤回、图片/贴纸消息、@提及、会话置顶与免打扰

-- 消息扩展：引用、撤回时间、图片键与 MIME、消息类型（text / image / sticker）
ALTER TABLE messages ADD COLUMN reply_to_id INTEGER;
ALTER TABLE messages ADD COLUMN revoked_at TEXT;
ALTER TABLE messages ADD COLUMN image_key TEXT;
ALTER TABLE messages ADD COLUMN image_mime TEXT;
ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';

-- 会话设置：置顶与免打扰，仅影响本人
ALTER TABLE friendships ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE friendships ADD COLUMN muted INTEGER NOT NULL DEFAULT 0;

-- @提及：一条消息可提及多个用户，读取时按 user_id 反查
CREATE TABLE message_mentions (
  message_id INTEGER NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX idx_message_mentions_user ON message_mentions (user_id, message_id);

-- 按 id 取会话最新消息：现有索引按 created_at，补上 id 维度避免回表排序
CREATE INDEX idx_messages_pair_id ON messages (sender_id, receiver_id, id);
CREATE INDEX idx_messages_pair_rev_id ON messages (receiver_id, sender_id, id);
