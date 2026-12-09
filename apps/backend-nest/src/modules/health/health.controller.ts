// 健康检查（对应 Express 版 GET /api/v1/health）：用于本地联调和部署后探活。
import { Controller, Get, Inject } from '@nestjs/common'
import { APP_ENV, type AppEnv } from '../../common/app-env'

@Controller('api/v1/health')
export class HealthController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  @Get()
  health(): {
    ok: boolean
    service: string
    env: string
    time: string
  } {
    return {
      ok: true,
      service: 'newyears-backend-nest',
      env: this.env.APP_ENV,
      time: new Date().toISOString(),
    }
  }
}
