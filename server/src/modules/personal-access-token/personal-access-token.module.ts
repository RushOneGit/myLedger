import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PersonalAccessTokenEntity } from './personal-access-token.entity';
import { PersonalAccessTokenService } from './personal-access-token.service';
import { PersonalAccessTokenController } from './personal-access-token.controller';

@Module({
  imports: [TypeOrmModule.forFeature([PersonalAccessTokenEntity])],
  controllers: [PersonalAccessTokenController],
  providers: [PersonalAccessTokenService],
  exports: [PersonalAccessTokenService],
})
export class PersonalAccessTokenModule {}
