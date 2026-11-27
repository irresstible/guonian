-- 注册验证码明文：演示环境没有短信通道，站长可在 D1 中查询验证码
ALTER TABLE register_codes ADD COLUMN code TEXT;
