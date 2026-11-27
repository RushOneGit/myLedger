import { type Money } from '../../common/money';
import { type AccountEntity } from '../../modules/account/account.entity';
import { type CreateManualTransferTransactionDto } from '../../modules/transaction/dtos/create-manual-transfer-transaction.dto';
import { type CreateTransactionDto } from '../../modules/transaction/dtos/create-transaction.dto';
import { type UpdateManualTransactionDto } from '../../modules/transaction/dtos/update-manual-transaction.dto';
import { type TransactionEntity } from '../../modules/transaction/transaction.entity';

export abstract class UnitOfWorkAbstractRepository {
  abstract createManual(
    amount: Money,
    delta: Money,
    account: AccountEntity,
    dto: CreateTransactionDto,
  ): Promise<TransactionEntity>;

  abstract updateManual(
    userId: string,
    id: string,
    dto: UpdateManualTransactionDto,
  ): Promise<TransactionEntity>;

  /**
   * Locks the transaction row, soft-deletes it and reverts its effect on the balance, atomically.
   * Throws NotFound if the row doesn't exist, isn't the user's, or was already deleted.
   */
  abstract deleteManual(userId: string, id: string): Promise<void>;

  abstract createManualTransfer(
    body: CreateManualTransferTransactionDto,
    amount: Money,
  ): Promise<void>;
}
