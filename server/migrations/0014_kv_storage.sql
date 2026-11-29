-- 0014_kv_storage.sql
-- 存储调整：图片二进制从 D1 BLOB 迁到 KV，D1 只保留键与 MIME；
-- 验证码等短 TTL 数据迁到 KV，删除对应表。

-- 相册：图片改存 KV
ALTER TABLE photos DROP COLUMN content_bytes;
ALTER TABLE photos ADD COLUMN storage_key TEXT;

-- 资料：头像改存 KV
ALTER TABLE profiles DROP COLUMN avatar_bytes;
ALTER TABLE profiles ADD COLUMN avatar_key TEXT;

-- 祝福：头像快照与动图改存 KV
ALTER TABLE wishes DROP COLUMN avatar_snapshot;
ALTER TABLE wishes DROP COLUMN image_bytes;
ALTER TABLE wishes ADD COLUMN avatar_key TEXT;
ALTER TABLE wishes ADD COLUMN image_key TEXT;

-- 祝福回复：动图改存 KV
ALTER TABLE wish_replies DROP COLUMN image_bytes;
ALTER TABLE wish_replies ADD COLUMN image_key TEXT;

-- 验证码迁到 KV 后不再需要这些表
DROP TABLE IF EXISTS captcha_challenges;
DROP TABLE IF EXISTS register_codes;
DROP TABLE IF EXISTS password_reset_codes;
