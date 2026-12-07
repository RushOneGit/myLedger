import { All, Controller, Req, Res } from '@nestjs/common';
import { AccountService } from '../account/account.service';
import { TransactionService } from '../transaction/transaction.service';
import type { Request, Response } from 'express';
import { makeMcpServerFactory } from './mcp-server.factory';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';

@Controller('mcp')
export class McpController {
  private readonly DEV_USER_ID: string = '0c122c20-c9d3-4c68-91a5-50e90ee94e00';
  private readonly nodeHandler: ReturnType<typeof toNodeHandler>;

  constructor(accountService: AccountService, transactionService: TransactionService) {
    const factory = makeMcpServerFactory(
      { accountService, transactionService },
      () => this.DEV_USER_ID,
    );
    const handler = createMcpHandler(factory);
    this.nodeHandler = toNodeHandler(handler);
  }

  @All()
  async handler(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.nodeHandler(req, res, req.body);
  }
}
