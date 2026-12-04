import { McpServer } from '@modelcontextprotocol/server';
import { type AccountService } from '../account/account.service';
import { accountsTools } from './tools/accounts.tools';
import { transactionsTool } from './tools/transactions.tool';
import { type TransactionService } from '../transaction/transaction.service';

export interface MCPDeps {
  accountService: AccountService;
  transactionService: TransactionService;
}

export function createMCPServer(userId: string, services: MCPDeps) {
  const server = new McpServer({ name: 'myledger', version: '1.0.0', title: 'myledger' });

  // all tools and resources
  accountsTools(server, userId, services.accountService);
  transactionsTool(server, userId, services.transactionService);

  return server;
}
