import { type McpServer } from '@modelcontextprotocol/server';
import { type TransactionService } from '../../transaction/transaction.service';
import { z } from 'zod/v4';
import { zPositiveAmount } from '../../../common/validation/positive-amount';
import { zIsoMoment } from '../../../common/validation/iso-moment';
import { SourceTransactionEnum, TransactionKindEnum } from '../../transaction/transaction.entity';
import { SORTED_LIST } from '../../transaction/dtos/query-transaction.dto';
import { zLimit, zPage } from '../../../common/validation/pagination';

export function transactionsTool(
  server: McpServer,
  userId: string,
  transactionService: TransactionService,
): void {
  server.registerTool(
    'list_transactions',
    {
      description:
        "List the current user's transactions, newest first by default. Amounts are decimal strings in the account's currency. Paginated: use page/limit and the returned count.",
      inputSchema: z.object({
        accountId: z.uuid().optional(),
        categoryId: z.uuid().optional(),
        amount: zPositiveAmount().optional(),
        kind: z.enum(TransactionKindEnum).optional(),
        source: z.enum(SourceTransactionEnum).optional(),
        uncategorized: z.boolean().optional(),
        sort: z.array(z.enum(SORTED_LIST)).optional(),
        from: zIsoMoment('from').optional().describe('Inclusive start (>= from)'),
        to: zIsoMoment('to').optional().describe('Exclusive end (< to)'),
        page: zPage(),
        limit: zLimit(),
      }),
    },
    async (query) => {
      const { data, count } = await transactionService.findAll(userId, query);
      const transactions = data.map((t) => ({
        id: t.id,
        operationDate: t.operationDate.toISOString(),
        // Money stays a string; currency comes from the account (no currency column on transactions)
        amount: t.amount,
        currency: t.account.currencyCode,
        originalAmount: t.originalAmount,
        originalCurrency: t.originalCurrencyCode,
        kind: t.kind,
        source: t.source,
        description: t.description,
        accountId: t.accountId,
        category: t.category ? { id: t.category.id, name: t.category.name } : null,
      }));
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ transactions, count, page: query.page, limit: query.limit }),
          },
        ],
      };
    },
  );
}
