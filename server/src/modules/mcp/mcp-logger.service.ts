import { Injectable, LogLevel } from '@nestjs/common';
import { CustomLoggerService } from '../../common/logger/custom-logger.service';

@Injectable()
export class McpLoggerService extends CustomLoggerService {
  protected override printMessages(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    _writeStreamType?: 'stdout' | 'stderr',
    errorStack?: unknown,
    params?: Record<string, unknown>,
  ): void {
    super.printMessages(messages, context, logLevel, 'stderr', errorStack, params);
  }
}
