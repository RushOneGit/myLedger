import { All, Controller, Req, Res, UseGuards } from '@nestjs/common';
import { AccountService } from '../account/account.service';
import { TransactionService } from '../transaction/transaction.service';
import type { Response } from 'express';
import { makeMcpServerFactory } from './mcp-server.factory';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { EntraAuthGuard, type McpHttpRequest } from './auth/entra-auth.guard';

@Controller('mcp')
@UseGuards(EntraAuthGuard)
export class McpController {
  private readonly nodeHandler: ReturnType<typeof toNodeHandler>;

  constructor(accountService: AccountService, transactionService: TransactionService) {
    const factory = makeMcpServerFactory({ accountService, transactionService }, (ctx) => {
      const userId = ctx.authInfo?.extra?.userId;
      if (typeof userId !== 'string') throw new Error('MCP request without an authenticated user');
      return userId;
    });
    const handler = createMcpHandler(factory, { legacy: 'stateless' });
    this.nodeHandler = toNodeHandler(handler);
  }

  @All()
  async handler(@Req() req: McpHttpRequest, @Res() res: Response): Promise<void> {
    await this.nodeHandler(req, res, req.body);
  }
}
