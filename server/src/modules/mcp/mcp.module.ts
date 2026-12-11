import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module';
import { UserModule } from '../user/user.module';
import { CustomLoggerModule } from '../../common/logger/custom-logger.module';
import { AccountModule } from '../account/account.module';
import { CategoryModule } from '../category/category.module';
import { TransactionModule } from '../transaction/transaction.module';
import { CurrencyModule } from '../currency/currency.module';
import { configValidationSchema } from '../../config-validation-schema';
import { ConfigModule } from '@nestjs/config';
import { PersonalAccessTokenModule } from '../personal-access-token/personal-access-token.module';
import { McpLoggerService } from './mcp-logger.service';
import path from 'node:path';
import { McpController } from './mcp.controller';
import { ProtectedResourceController } from './auth/protected-resource.controller';
import { ProtectedResourceService } from './auth/protected-resource.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true, // Makes ConfigService available everywhere without re-importing
      validationSchema: configValidationSchema,
      envFilePath: path.resolve(__dirname, '../../../.env'),
    }),
    DatabaseModule,
    UserModule,
    CustomLoggerModule,
    AccountModule,
    CategoryModule,
    TransactionModule,
    CurrencyModule,
    PersonalAccessTokenModule,
  ],
  controllers: [McpController, ProtectedResourceController],
  providers: [McpLoggerService, ProtectedResourceService],
  exports: [McpLoggerService],
})
export class McpModule {}
