import { Module } from '@nestjs/common';
import { TransactionModule } from './transaction.module';
import { TransactionController } from './transaction.controller';

/** HTTP layer for transactions. Imported only by the API (AppModule), never by the MCP apps. */
@Module({
  imports: [TransactionModule],
  controllers: [TransactionController],
})
export class TransactionHttpModule {}
