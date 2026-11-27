import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { UnitOfWorkAbstractRepository } from './unit-of-work.abstract.repository';
import { AccountEntity } from '../../modules/account/account.entity';
import {
  SourceTransactionEnum,
  TransactionEntity,
  TransactionKindEnum,
} from '../../modules/transaction/transaction.entity';
import { DataSource, IsNull } from 'typeorm';
import { Money } from '../../common/money';
import { CreateTransactionDto } from '../../modules/transaction/dtos/create-transaction.dto';
import { UpdateManualTransactionDto } from '../../modules/transaction/dtos/update-manual-transaction.dto';
import { CreateManualTransferTransactionDto } from '../../modules/transaction/dtos/create-manual-transfer-transaction.dto';
import { TypeOrmTransactionAbstractRepository } from '../../modules/transaction/typeorm-transaction.repository';
import { TypeOrmAccountRepository } from '../../modules/account/typeorm-account.repository';
import { CategoryService } from '../../modules/category/category.service';
import { signedAmount } from '../../common/money/signed-amount';
import { CurrencyRegistry } from '../../modules/currency/currency.registry';

@Injectable()
export class TypeOrmUnitOfWorkAbstractRepository extends UnitOfWorkAbstractRepository {
  constructor(
    private readonly dataSource: DataSource,
    private readonly currencyRegistry: CurrencyRegistry,
    private readonly categoryService: CategoryService,
  ) {
    super();
  }

  createManual(
    amount: Money,
    delta: Money,
    account: AccountEntity,
    dto: CreateTransactionDto,
  ): Promise<TransactionEntity> {
    return this.dataSource.transaction(async (manager) => {
      const transaction = manager.create(TransactionEntity, {
        amount: amount.toString(),
        accountId: account.id,
        categoryId: dto.categoryId ?? null,
        description: dto.description,
        operationDate: new Date(dto.operationDate),
        kind: dto.kind,
        source: SourceTransactionEnum.Manual,
      });
      const saved = await manager.save(transaction);
      await manager.increment(AccountEntity, { id: account.id }, 'balance', delta.toString());
      return saved;
    });
  }

  updateManual(
    userId: string,
    id: string,
    dto: UpdateManualTransactionDto,
  ): Promise<TransactionEntity> {
    return this.dataSource.transaction(async (manager) => {
      const txRepo = new TypeOrmTransactionAbstractRepository(
        manager.getRepository(TransactionEntity),
      );

      const accRepo = new TypeOrmAccountRepository(manager.getRepository(AccountEntity));

      const entity = await txRepo.findOneManual(id, userId, true);
      if (!entity)
        throw new NotFoundException(
          `Transaction with id: ${id} not found or the source of operation is not Manual`,
        );

      if (entity.kind === TransactionKindEnum.Transfer) {
        throw new ConflictException(
          'Transfer transactions cannot be edited here; they are managed as a pair',
        );
      }

      const account = await accRepo.findOne(userId, entity.accountId, true);
      if (!account || account.archivedFlag) throw new NotFoundException('Account not found');

      if (dto.categoryId) {
        await this.categoryService.findOne(userId, dto.categoryId);
      }

      const oldEffect = signedAmount(
        entity.kind,
        this.currencyRegistry.money(entity.amount, account.currencyCode),
      );

      const newAmount = this.currencyRegistry.money(dto.amount, account.currencyCode);
      const newEffect = signedAmount(dto.kind, newAmount);

      const delta = newEffect.subtract(oldEffect);

      const transaction = manager.merge(TransactionEntity, entity, {
        operationDate: new Date(dto.operationDate),
        description: dto.description,
        categoryId: dto.categoryId ?? null,
        amount: newAmount.toString(),
        kind: dto.kind,
      });
      const save = await manager.save(transaction);

      if (!delta.isZero()) {
        await manager.increment(
          AccountEntity,
          { id: entity.accountId },
          'balance',
          delta.toString(),
        );
      }

      return save;
    });
  }

  deleteManual(userId: string, id: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const txRepo = new TypeOrmTransactionAbstractRepository(
        manager.getRepository(TransactionEntity),
      );
      const accRepo = new TypeOrmAccountRepository(manager.getRepository(AccountEntity));

      // Same lock order as updateManual (transaction row, then account row) so the two can't deadlock.
      // A concurrent edit or delete of this row waits here; after it commits we read its result
      // (or get null if it was soft-deleted), so the delta below is never based on a stale amount.
      const entity = await txRepo.findOneManual(id, userId, true);
      if (!entity) throw new NotFoundException(`Transaction with id: ${id} not found`);

      if (entity.kind === TransactionKindEnum.Transfer) {
        throw new ConflictException(
          'Transfer transactions cannot be deleted here; they are managed as a pair',
        );
      }

      // Locked so a concurrent archive waits until we commit.
      const account = await accRepo.findOne(userId, entity.accountId, true);
      if (!account || account.archivedFlag) throw new NotFoundException('Account not found');

      const amount = this.currencyRegistry.money(entity.amount, account.currencyCode);
      const delta = signedAmount(entity.kind, amount);

      // Safety net: the row lock already guarantees the row is still live.
      const result = await manager.softDelete(TransactionEntity, { id, deletedAt: IsNull() });
      if (!result.affected) throw new NotFoundException(`Transaction with id: ${id} not found`);

      await manager.decrement(AccountEntity, { id: account.id }, 'balance', delta.toString());
    });
  }

  createManualTransfer(body: CreateManualTransferTransactionDto, amount: Money): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      // Trx A
      const fromTransaction = manager.create(TransactionEntity, {
        amount: amount.toString(),
        accountId: body.fromAccountId,
        operationDate: new Date(body.operationDate),
        kind: TransactionKindEnum.Transfer,
        source: SourceTransactionEnum.Manual,
      });
      const fromTransactionSaved = await manager.save(fromTransaction);

      // Trx B, add transferPairId from A
      const toTransaction = manager.create(TransactionEntity, {
        amount: amount.toString(),
        accountId: body.toAccountId,
        operationDate: new Date(body.operationDate),
        kind: TransactionKindEnum.Transfer,
        source: SourceTransactionEnum.Manual,
        transferPairId: fromTransactionSaved.id,
      });
      const toTransactionSaved = await manager.save(toTransaction);

      // Re-save Trx A add transferPairId from B
      await manager.save(
        manager.merge(TransactionEntity, fromTransaction, {
          transferPairId: toTransactionSaved.id,
        }),
      );

      // Update balance of Account From
      await manager.decrement(
        AccountEntity,
        { id: body.fromAccountId },
        'balance',
        amount.toString(),
      );

      // Update balance of Account To
      await manager.increment(
        AccountEntity,
        { id: body.toAccountId },
        'balance',
        amount.toString(),
      );
    });
  }
}
