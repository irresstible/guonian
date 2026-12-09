-- 注册验证码：按手机号保存一次性验证码哈希，5 分钟过期，输错 5 次作废
CREATE TABLE IF NOT EXISTS register_codes (
  account TEXT PRIMARY KEY,
  -- 只存哈希，避免数据库泄露后被直接使用
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
