-- 相册互动：登录用户可喜欢照片，再次点击取消
CREATE TABLE photo_likes (
  photo_id INTEGER NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (photo_id, user_id)
);

CREATE INDEX idx_photo_likes_user ON photo_likes (user_id);
