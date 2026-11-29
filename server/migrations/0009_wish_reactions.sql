-- 祝福墙互动：表情回应 + 匿名发布
ALTER TABLE wishes ADD COLUMN is_anonymous INTEGER NOT NULL DEFAULT 0;

-- 同一用户对同一条祝福的每种表情只能回应一次，再次点击即取消
CREATE TABLE wish_reactions (
  wish_id INTEGER NOT NULL REFERENCES wishes (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reaction TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (wish_id, user_id, reaction)
);

CREATE INDEX idx_wish_reactions_user ON wish_reactions (user_id);
