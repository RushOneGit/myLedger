import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { TransactionEntity } from './transaction.entity';
import { FindAllEntities } from '../../common/interfaces';
import { QueryTransactionDto } from './dtos/query-transaction.dto';
import { CreateTransactionDto } from './dtos/create-transaction.dto';
import { AccountService } from '../account/account.service';
import { AccountTypeEnum } from '../account/account.entity';
import { UpdateManualTransactionDto } from './dtos/update-manual-transaction.dto';
import { UpdateCategoryTransactionDto } from './dtos/update-category-transaction.dto';
import { CategoryService } from '../category/category.service';
import { CurrencyRegistry } from '../currency/currency.registry';
import { signedAmount } from '../../common/money/signed-amount';
import { TransactionAbstractRepository } from './transaction.abstract.repository';
import { UnitOfWorkAbstractRepository } from '../../shared/unit-of-work/unit-of-work.abstract.repository';
import { CreateManualTransferTransactionDto } from './dtos/create-manual-transfer-transaction.dto';

@Injectable()
export class TransactionService {
  constructor(
    private readonly transactionAbstractRepository: TransactionAbstractRepository,
    private readonly unitOfWork: UnitOfWorkAbstractRepository,
    private readonly accountService: AccountService,
    private readonly categoryService: CategoryService,
    private readonly currencyRegistry: CurrencyRegistry,
  ) {}

  async findAll(
    userId: string,
    query: QueryTransactionDto,
  ): Promise<FindAllEntities<TransactionEntity>> {
    const [data, count] = await this.transactionAbstractRepository.findAll(userId, query);
    return { data, count };
  }

  async findOne(userId: string, id: string): Promise<TransactionEntity> {
    const entity = await this.transactionAbstractRepository.findOne(id, userId);

    if (!entity) throw new NotFoundException(`Transaction not found`);
    return entity;
  }

  async createManual(userId: string, dto: CreateTransactionDto): Promise<TransactionEntity> {
    const account = await this.accountService.findOne(userId, dto.accountId);
    if (account.type !== AccountTypeEnum.Cash) {
      throw new NotFoundException(`Cash account not found`);
    }

    if (dto.categoryId) {
      await this.categoryService.findOne(userId, dto.categoryId);
    }

    const amount = this.currencyRegistry.money(dto.amount, account.currencyCode);
    const delta = signedAmount(dto.kind, amount);

    return this.unitOfWork.createManual(amount, delta, account, dto);
  }

  async updateManual(
    userId: string,
    id: string,
    dto: UpdateManualTransactionDto,
  ): Promise<TransactionEntity> {
    return this.unitOfWork.updateManual(userId, id, dto);
  }

  async updateCategory(
    userId: string,
    id: string,
    dto: UpdateCategoryTransactionDto,
  ): Promise<TransactionEntity> {
    const entity = await this.transactionAbstractRepository.findOneSynced(id, userId);
    if (!entity) throw new NotFoundException(`Transaction with id: ${id} not found`);

    if (dto.categoryId) {
      await this.categoryService.findOne(userId, dto.categoryId); // 404 if it belongs to someone else or is archived
    }

    return this.transactionAbstractRepository.update(entity, {
      categoryId: dto.categoryId ?? null,
      categoryManual: true,
    });
  }

  async deleteManual(userId: string, id: string): Promise<void> {
    return this.unitOfWork.deleteManual(userId, id);
  }

  async createManualTransfer(
    userId: string,
    body: CreateManualTransferTransactionDto,
  ): Promise<void> {
    const fromAccount = await this.accountService.findOne(userId, body.fromAccountId);
    const toAccount = await this.accountService.findOne(userId, body.toAccountId);

    // Same rule as createManual: synced accounts get their balance from the bank,
    // a manual transfer there would be counted twice once the sync imports the real one.
    if (fromAccount.type !== AccountTypeEnum.Cash || toAccount.type !== AccountTypeEnum.Cash) {
      throw new NotFoundException(`Cash account not found`);
    }

    if (fromAccount.currencyCode !== toAccount.currencyCode) {
      throw new UnprocessableEntityException('Currency must be the same');
    }

    const amount = this.currencyRegistry.money(body.amount, fromAccount.currencyCode);

    return this.unitOfWork.createManualTransfer(body, amount);
  }
}
