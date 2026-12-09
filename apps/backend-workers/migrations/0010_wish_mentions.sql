-- @提及：把祝福/回复中提到的好友落库，便于后续高亮、通知与追溯
CREATE TABLE wish_mentions (
  wish_id INTEGER NOT NULL REFERENCES wishes (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (wish_id, user_id)
);

CREATE INDEX idx_wish_mentions_user ON wish_mentions (user_id);

CREATE TABLE wish_reply_mentions (
  reply_id INTEGER NOT NULL REFERENCES wish_replies (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (reply_id, user_id)
);

CREATE INDEX idx_wish_reply_mentions_user ON wish_reply_mentions (user_id);
