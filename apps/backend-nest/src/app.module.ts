// 根模块：装配公共 Provider 与全部业务模块。
// CommonModule 为 @Global：APP_ENV 与 RealtimeService 在所有特性模块内可直接注入。
// multer 全局挂载：只解析 multipart 请求，对 JSON 请求直接放行，
// 控制器统一用 getUploadedFile(req, field) 取文件、req.body 取文本字段。
import { Module, type NestModule, MiddlewareConsumer, RequestMethod } from '@nestjs/common'
import { CommonModule } from './common/common.module'
import { uploadAny } from './common/http'
import { AuthModule } from './modules/auth/auth.module'
import { AvatarsModule } from './modules/avatars/avatars.module'
import { ChatModule } from './modules/chat/chat.module'
import { NotificationsModule } from './modules/notifications/notifications.module'
import { PhotosModule } from './modules/photos/photos.module'
import { SearchModule } from './modules/search/search.module'
import { WishesModule } from './modules/wishes/wishes.module'
import { HealthModule } from './modules/health/health.module'

@Module({
  imports: [
    CommonModule,
    HealthModule,
    AuthModule,
    AvatarsModule,
    ChatModule,
    NotificationsModule,
    PhotosModule,
    SearchModule,
    WishesModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // POST 全量挂 multer：非 multipart 请求 multer 会直接 next()，行为无副作用
    consumer.apply(uploadAny).forRoutes({ path: '*splat', method: RequestMethod.POST })
  }
}
