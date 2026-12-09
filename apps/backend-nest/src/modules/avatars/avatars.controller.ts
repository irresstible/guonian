// 头像公开读取接口（对应 Express 版 avatars.ts）。SQLite 只存 avatar_key / avatar_mime，二进制在本地文件。
// 头像不属于敏感数据，因此无需鉴权，允许游客与 <img> 直接访问。
import { Controller, Get, Inject, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { APP_ENV, type AppEnv } from '../../common/app-env'
import { ApiError } from '../../common/errors'
import { getImage } from '../../common/storage'

@Controller('api/v1/avatars')
export class AvatarsController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  // 公开读取头像：头像本身不敏感，允许游客与 <img> 直接访问
  @Get(':userId')
  async findOne(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const userId = Number(req.params.userId)
    // 非法 id 与“无头像”同样返回 404，避免暴露用户是否存在
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new ApiError(404, 'NOT_FOUND', '头像不存在')
    }

    const row = await env.db
      .prepare('SELECT avatar_key, avatar_mime FROM profiles WHERE user_id = ?')
      .bind(userId)
      .first<{ avatar_key: string | null; avatar_mime: string | null }>()
    // 元数据与二进制缺一即视为无头像，统一按不存在处理
    const bytes = await getImage(env, row?.avatar_key ?? null)
    if (!bytes || !row?.avatar_mime) throw new ApiError(404, 'NOT_FOUND', '头像不存在')

    // 头像地址带版本参数，内容不可变，因此可放心长缓存一天
    res.set({
      'content-type': row.avatar_mime,
      'cache-control': 'public, max-age=86400',
    })
    res.send(bytes)
  }
}
