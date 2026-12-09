// 公共模块：AppEnv 工厂与实时服务，@Global 使全部特性模块的控制器/守卫都能注入 APP_ENV。
import { Global, Module } from '@nestjs/common'
import { RealtimeService } from './realtime'
import { appEnvProvider } from './app-env.provider'

@Global()
@Module({
  providers: [RealtimeService, appEnvProvider],
  exports: [RealtimeService, appEnvProvider],
})
export class CommonModule {}
