import { Module } from '@nestjs/common';
import { AccountModule } from './account.module';
import { AccountController } from './account.controller';

/** HTTP layer for accounts. Imported only by the API (AppModule), never by the MCP apps. */
@Module({
  imports: [AccountModule],
  controllers: [AccountController],
})
export class AccountHttpModule {}
