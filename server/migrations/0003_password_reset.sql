-- 找回密码验证码：按账号保存一次性验证码哈希，5 分钟过期
CREATE TABLE IF NOT EXISTS password_reset_codes (
  account TEXT PRIMARY KEY,
  -- 只存哈希，避免数据库泄露后被直接使用
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  -- 输错次数：超过上限要求重新获取验证码
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
