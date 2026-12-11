import { NestFactory } from '@nestjs/core';
import { McpLoggerService } from './modules/mcp/mcp-logger.service';
import { ConfigService } from '@nestjs/config';
import { McpModule } from './modules/mcp/mcp.module';

async function bootstrap() {
  const app = await NestFactory.create(McpModule, {
    bufferLogs: true,
  });

  const config = app.get(ConfigService);
  const port = config.get<number>('MCP_PORT');

  app.useLogger(app.get(McpLoggerService));

  app.enableCors({ exposedHeaders: ['WWW-Authenticate'] });

  await app.listen(port ?? 3001);
}

void bootstrap().catch((err: unknown) => {
  console.error('MCP server failed to start:', err); // console.error → stderr, so stdout stays clean
  process.exit(1);
});
