-- 祝福回复：回复与账号绑定，仅登录用户可回复他人的祝福
CREATE TABLE IF NOT EXISTS wish_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wish_id INTEGER NOT NULL REFERENCES wishes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- 回复时的昵称快照
  name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wish_replies_wish ON wish_replies (wish_id, id);
