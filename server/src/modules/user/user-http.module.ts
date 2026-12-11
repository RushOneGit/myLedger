import { Module } from '@nestjs/common';
import { UserModule } from './user.module';
import { UserController } from './user.controller';

/** HTTP layer for users. Imported only by the API (AppModule), never by the MCP apps. */
@Module({
  imports: [UserModule],
  controllers: [UserController],
})
export class UserHttpModule {}
