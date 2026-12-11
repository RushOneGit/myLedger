import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { configValidationSchema } from './config-validation-schema';

import { HealthModule } from './modules/health/health.module';
import { DatabaseModule } from './modules/database/database.module';
import { UserHttpModule } from './modules/user/user-http.module';
import { RedisModule } from './common/redis/redis.module';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { CatchEverythingFilter } from './common/filters/catch-everything.filter';
import { CustomLoggerModule } from './common/logger/custom-logger.module';
import { AccountHttpModule } from './modules/account/account-http.module';
import { CategoryModule } from './modules/category/category.module';
import { TransactionHttpModule } from './modules/transaction/transaction-http.module';
import { CurrencyModule } from './modules/currency/currency.module';
import { AuthModule } from './modules/auth/auth.module';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PersonalAccessTokenHttpModule } from './modules/personal-access-token/personal-access-token-http.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true, // Makes ConfigService available everywhere without re-importing
      validationSchema: configValidationSchema,
      envFilePath: ['.env'],
    }),
    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60000,
          limit: 100,
        },
      ],
    }),
    AuthModule,
    DatabaseModule,
    HealthModule,
    // *HttpModule = controllers + their domain module; MCP apps import only the domain modules
    UserHttpModule,
    RedisModule,
    CustomLoggerModule,
    AccountHttpModule,
    CategoryModule,
    TransactionHttpModule,
    CurrencyModule,
    PersonalAccessTokenHttpModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: CatchEverythingFilter,
    },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
