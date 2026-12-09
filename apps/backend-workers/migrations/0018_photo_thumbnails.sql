-- 0018_photo_thumbnails.sql
-- 相册缩略图：列表只加载小图，灯箱再使用原图
ALTER TABLE photos ADD COLUMN thumb_key TEXT;
ALTER TABLE photos ADD COLUMN thumb_mime TEXT;
