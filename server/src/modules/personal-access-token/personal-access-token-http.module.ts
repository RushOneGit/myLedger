import { Module } from '@nestjs/common';
import { PersonalAccessTokenModule } from './personal-access-token.module';
import { PersonalAccessTokenController } from './personal-access-token.controller';

/** HTTP layer for personal access tokens. Imported only by the API (AppModule), never by the MCP apps. */
@Module({
  imports: [PersonalAccessTokenModule],
  controllers: [PersonalAccessTokenController],
})
export class PersonalAccessTokenHttpModule {}
