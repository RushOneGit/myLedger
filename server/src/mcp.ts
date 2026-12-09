import { NestFactory } from '@nestjs/core';
import { McpModule } from './modules/mcp/mcp.module';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { PersonalAccessTokenService } from './modules/personal-access-token/personal-access-token.service';
import { ConfigService } from '@nestjs/config';
import { McpLoggerService } from './modules/mcp/mcp-logger.service';
import { makeMcpServerFactory } from './modules/mcp/mcp-server.factory';
import { AccountService } from './modules/account/account.service';
import { TransactionService } from './modules/transaction/transaction.service';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(McpModule, {
    bufferLogs: true,
  });
  // custom Logger
  app.useLogger(app.get(McpLoggerService));

  // create server
  const config = app.get(ConfigService);

  // The process environment (process.env). The MCP client puts it there when it starts the server
  // It's not from .env
  const token = config.get<string>('MYLEDGER_PAT');
  if (!token) throw new Error('Pat token is not set');
  const userId = await app.get(PersonalAccessTokenService).resolve(token);

  if (!userId) throw new Error('User not found');

  serveStdio(
    makeMcpServerFactory(
      {
        accountService: app.get(AccountService),
        transactionService: app.get(TransactionService),
      },
      () => userId,
    ),
  );
}
bootstrap().catch((err: unknown) => {
  console.error('MCP server failed to start:', err); // console.error → stderr, so stdout stays clean
  process.exit(1);
});
