-- 0020_local_kv.sql
-- Express 版后端本地存储：图片二进制已改为本地文件（data/uploads），
-- 验证码等短 TTL 数据从 Cloudflare KV 改为 SQLite 表，键与 TTL 语义与 KV 一致。
CREATE TABLE IF NOT EXISTS kv_store (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kv_store_expires ON kv_store (expires_at);
