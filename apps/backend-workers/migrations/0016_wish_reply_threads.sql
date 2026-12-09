-- 0016_wish_reply_threads.sql
-- 回复楼层支持多层：回复可指向同一条祝福下的另一条回复（parent_id）
-- 指向不存在或不属于本条祝福的 parent 会被服务端拒绝；历史回复 parent_id 为 NULL，作为根楼层
ALTER TABLE wish_replies ADD COLUMN parent_id INTEGER REFERENCES wish_replies (id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_wish_replies_parent ON wish_replies (parent_id);
