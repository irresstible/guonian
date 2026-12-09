// 全局搜索（对应 Express 版 search.ts）：公开的祝福与照片，按关键词同时返回两类结果。
// 不搜索私聊内容与匿名祝福的作者，避免泄露隐私。
import { Controller, Get, Inject, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { APP_ENV, type AppEnv } from '../../common/app-env'
import { ApiError } from '../../common/errors'

const MAX_KEYWORD_LENGTH = 30
const RESULT_LIMIT = 12

// 去掉 LIKE 通配符，避免用户输入 % 时匹配全部内容
const normalizeKeyword = (value: string) => value.trim().replace(/[%_\\]/g, ' ')

@Controller('api/v1/search')
export class SearchController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  @Get()
  async search(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const raw = String(req.query.q ?? '').trim()
    if (!raw) return void res.json({ ok: true, wishes: [], photos: [] })
    if (raw.length > MAX_KEYWORD_LENGTH) {
      throw new ApiError(400, 'VALIDATION_ERROR', `搜索词不能超过 ${MAX_KEYWORD_LENGTH} 个字符`)
    }

    const keyword = normalizeKeyword(raw)
    const like = `%${keyword}%`

    const wishRows = await env.db
      .prepare(
        `SELECT w.id, w.content, w.name, w.created_at, w.is_anonymous,
            w.image_key IS NOT NULL AS has_image, u.account,
            p.nickname,
            (SELECT COUNT(*) FROM wish_replies r WHERE r.wish_id = w.id) AS reply_count
     FROM wishes w
     LEFT JOIN users u ON u.id = w.user_id
     LEFT JOIN profiles p ON p.user_id = w.user_id
     WHERE w.content LIKE ?
        OR (w.is_anonymous = 0 AND (w.name LIKE ? OR u.account LIKE ? OR p.nickname LIKE ?))
     ORDER BY w.id DESC
     LIMIT ?`,
      )
      .bind(like, like, like, like, RESULT_LIMIT)
      .all<{
        id: number
        content: string
        name: string
        created_at: string
        is_anonymous: number
        has_image: number
        account: string | null
        nickname: string | null
        reply_count: number
      }>()

    const photoRows = await env.db
      .prepare(
        `SELECT p.id, p.description, p.created_at, p.thumb_key, u.account, pr.nickname
     FROM photos p
     LEFT JOIN users u ON u.id = p.owner_id
     LEFT JOIN profiles pr ON pr.user_id = p.owner_id
     WHERE p.description LIKE ? OR u.account LIKE ? OR pr.nickname LIKE ?
     ORDER BY p.id DESC
     LIMIT ?`,
      )
      .bind(like, like, like, RESULT_LIMIT)
      .all<{
        id: number
        description: string
        created_at: string
        thumb_key: string | null
        account: string | null
        nickname: string | null
      }>()

    res.json({
      ok: true,
      wishes: wishRows.results.map((row) => {
        const anonymous = row.is_anonymous === 1
        return {
          id: row.id,
          content: row.content,
          // 匿名祝福不返回作者信息
          authorName: anonymous ? '匿名祝福' : (row.nickname ?? row.name ?? row.account ?? ''),
          createdAt: row.created_at,
          replyCount: row.reply_count ?? 0,
          hasImage: Boolean(row.has_image),
        }
      }),
      photos: photoRows.results.map((row) => ({
        id: row.id,
        description: row.description,
        ownerName: row.nickname ?? row.account ?? '',
        createdAt: row.created_at,
        url: `/api/v1/photos/${row.id}/file`,
        thumbUrl: row.thumb_key ? `/api/v1/photos/${row.id}/thumb` : `/api/v1/photos/${row.id}/file`,
      })),
    })
  }
}
