-- 0019_sessions_nudges_notifications.sql
-- 登录设备管理：刷新令牌记录设备信息与最近使用时间
ALTER TABLE refresh_tokens ADD COLUMN user_agent TEXT;
ALTER TABLE refresh_tokens ADD COLUMN ip_address TEXT;
ALTER TABLE refresh_tokens ADD COLUMN last_used_at TEXT;

-- 拍一拍冷却：按发送者 + 接收者记录最近一次触发时间
CREATE TABLE IF NOT EXISTS chat_nudges (
  sender_id INTEGER NOT NULL,
  receiver_id INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (sender_id, receiver_id)
);

-- 通知聚合：同一目标的多次互动合并为一条，count 记录合并次数
ALTER TABLE notifications ADD COLUMN count INTEGER NOT NULL DEFAULT 1;
