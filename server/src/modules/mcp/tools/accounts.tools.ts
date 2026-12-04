import { z } from 'zod/v4';
import { NotFoundException } from '@nestjs/common';
import { zLimit, zPage } from '../../../common/validation/pagination';
import { type AccountService } from '../../account/account.service';
import { AccountTypeEnum } from '../../account/account.entity';
import { SORTED_LIST } from '../../account/dtos/query-account.dto';
import { type McpServer } from '@modelcontextprotocol/server';

export function accountsTools(
  server: McpServer,
  userId: string,
  accountService: AccountService,
): void {
  server.registerTool(
    'list_accounts',
    {
      description: 'Get the all accounts from database',
      inputSchema: z.object({
        name: z.string().optional(),
        type: z.enum(AccountTypeEnum).optional(),
        archivedFlag: z.boolean().default(false).optional(),
        sort: z.array(z.enum(SORTED_LIST)).optional(),
        page: zPage(),
        limit: zLimit(),
      }),
    },
    async (query) => {
      const { data, count } = await accountService.findAll(userId, query);

      const accounts = data.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        balance: a.balance,
        currency: a.currencyCode,
      }));

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ accounts, count }),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_account_balance',
    {
      description:
        "Get the current balance of one of the user's accounts. The balance is computed by the server " +
        "(sum of the account's transactions) and returned as a decimal string with its currency; " +
        'do not add up transactions yourself. Archived or unknown accounts return "not found".',
      inputSchema: z.object({
        accountId: z.uuid().describe('Account id, e.g. from list_accounts'),
      }),
    },
    async ({ accountId }) => {
      try {
        // Same ownership rule as GET /accounts/:id: another user's account → not found
        const account = await accountService.findOne(userId, accountId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                accountId: account.id,
                name: account.name,
                balance: account.balance,
                currency: account.currencyCode,
              }),
            },
          ],
        };
      } catch (err) {
        // A tool error the model can read, not a protocol error
        if (err instanceof NotFoundException) {
          return { isError: true, content: [{ type: 'text', text: err.message }] };
        }
        throw err;
      }
    },
  );
}
