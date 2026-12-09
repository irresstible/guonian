import { Module } from '@nestjs/common'
import { WishesController } from './wishes.controller'

@Module({
  controllers: [WishesController],
})
export class WishesModule {}
