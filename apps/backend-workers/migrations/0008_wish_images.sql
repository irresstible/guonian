-- 祝福与回复支持动图附件：图片 BLOB 直接存 D1，默认无附件
ALTER TABLE wishes ADD COLUMN image_bytes BLOB;
ALTER TABLE wishes ADD COLUMN image_mime TEXT;

ALTER TABLE wish_replies ADD COLUMN image_bytes BLOB;
ALTER TABLE wish_replies ADD COLUMN image_mime TEXT;
