import { ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { accountCash, buildAccount } from '../../../test/fixtures/account.fixture';
import { userId } from '../../../test/fixtures/user.fixture';
import { Money } from '../../common/money';
import { AccountTypeEnum } from '../account/account.entity';
import { TransactionKindEnum } from './transaction.entity';
import { TransactionService } from './transaction.service';
import { categoryData } from '../../../test/fixtures/category.fixture';

function setup() {
  const transactionAbstractRepository = {
    findAll: vi.fn(),
    findOne: vi.fn(),
    findOneManual: vi.fn(),
    findOneSynced: vi.fn(),
    update: vi.fn(),
  };

  const unitOfWork = {
    createManual: vi.fn(),
    updateManual: vi.fn(),
    deleteManual: vi.fn(),
    createManualTransfer: vi.fn(),
  };

  const accountService = { findOne: vi.fn().mockResolvedValue(accountCash) };

  const categoryService = { findOne: vi.fn() };

  // Real Money, without the DB-backed registry
  const currencyRegistry = {
    money: (amount: string, code: string) => Money.of(amount, { code, maxScale: 2 }),
  };

  const service = new TransactionService(
    transactionAbstractRepository,
    unitOfWork,
    accountService as never,
    categoryService as never,
    currencyRegistry as never,
  );

  return { service, transactionAbstractRepository, unitOfWork, accountService, categoryService };
}

describe('TransactionService', () => {
  describe('Create manual', () => {
    it('passes amount 100 and delta -100 for an expense', async () => {
      const { service, unitOfWork } = setup();
      await service.createManual(userId, {
        accountId: accountCash.id,
        operationDate: '2026-11-01T10:00:00+02:00',
        kind: TransactionKindEnum.Expense,
        amount: '100',
      });

      expect(unitOfWork.createManual).toHaveBeenCalledOnce();
      const [amount, delta] = unitOfWork.createManual.mock.calls[0] as [Money, Money];
      expect(delta.toString()).toBe('-100');
      expect(amount.toString()).toBe('100');
    });

    it('passes amount 100 and delta 100 for an income', async () => {
      const { service, unitOfWork } = setup();
      await service.createManual(userId, {
        accountId: accountCash.id,
        operationDate: '2026-11-01T10:00:00+02:00',
        kind: TransactionKindEnum.Income,
        amount: '100',
      });

      expect(unitOfWork.createManual).toHaveBeenCalledOnce();
      const [amount, delta] = unitOfWork.createManual.mock.calls[0] as [Money, Money];
      expect(delta.toString()).toBe('100');
      expect(amount.toString()).toBe('100');
    });

    it('throws 404 for a non-cash account and does not call unitOfWork', async () => {
      const wrongAccount = buildAccount(AccountTypeEnum.Mono);
      const { service, accountService, unitOfWork } = setup();

      accountService.findOne.mockResolvedValue(wrongAccount);

      await expect(
        service.createManual(userId, {
          accountId: wrongAccount.id,
          operationDate: '2026-11-01T10:00:00+02:00',
          kind: TransactionKindEnum.Income,
          amount: '100',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(unitOfWork.createManual).not.toHaveBeenCalled();
    });

    it('does not save when categoryService.findOne throws', async () => {
      const { service, categoryService, unitOfWork } = setup();
      categoryService.findOne.mockRejectedValue(new NotFoundException());

      await expect(
        service.createManual(userId, {
          accountId: accountCash.id,
          categoryId: categoryData.id,
          operationDate: '2026-11-01T10:00:00+02:00',
          kind: TransactionKindEnum.Income,
          amount: '100',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(unitOfWork.createManual).not.toHaveBeenCalled();
    });
  });

  // The lookup, the 404/409 rules and the delta calculation run inside the unit of work,
  // under a row lock (see TypeOrmUnitOfWorkAbstractRepository.updateManual). They are covered
  // end to end in test/transaction.e2e.spec.ts; here we only check the delegation.
  describe('Update manual', () => {
    const dto = {
      operationDate: '2026-11-01T10:00:00+02:00',
      amount: '100',
      kind: TransactionKindEnum.Income,
    };

    it('delegates to unitOfWork with the user, the id and the dto, and returns its result', async () => {
      const { service, unitOfWork } = setup();
      const saved = { id: 'tx-1' };
      unitOfWork.updateManual.mockResolvedValue(saved);

      await expect(service.updateManual(userId, 'tx-1', dto)).resolves.toBe(saved);

      expect(unitOfWork.updateManual).toHaveBeenCalledExactlyOnceWith(userId, 'tx-1', dto);
    });

    it.each([new NotFoundException(), new ConflictException()])(
      'propagates %s from unitOfWork',
      async (error) => {
        const { service, unitOfWork } = setup();
        unitOfWork.updateManual.mockRejectedValue(error);

        await expect(service.updateManual(userId, 'tx-1', dto)).rejects.toBe(error);
      },
    );
  });

  describe('Update category', () => {
    it('sets categoryManual: true', async () => {
      const { service, transactionAbstractRepository } = setup();
      const exists = {
        id: 'tx-1',
        categoryId: categoryData.id,
        categoryManual: false,
      };
      transactionAbstractRepository.findOneSynced.mockResolvedValue(exists);

      await service.updateCategory(userId, 'tx-1', {
        categoryId: categoryData.id,
      });

      expect(transactionAbstractRepository.update).toHaveBeenCalledWith(
        exists,
        expect.objectContaining({ categoryManual: true }),
      );
    });

    it('stores null when categoryId is omitted', async () => {
      const { service, transactionAbstractRepository } = setup();
      const exists = {
        id: 'tx-1',
        categoryId: categoryData.id,
        categoryManual: false,
      };
      transactionAbstractRepository.findOneSynced.mockResolvedValue(exists);

      await service.updateCategory(userId, 'tx-1', {});

      expect(transactionAbstractRepository.update).toHaveBeenCalledWith(
        exists,
        expect.objectContaining({ categoryId: null }),
      );
    });

    it("does not update when the category is another user's or archived", async () => {
      const { service, transactionAbstractRepository, categoryService } = setup();
      transactionAbstractRepository.findOneSynced.mockResolvedValue({
        id: 'tx-1',
        categoryManual: false,
      });
      categoryService.findOne.mockRejectedValue(new NotFoundException());

      await expect(
        service.updateCategory(userId, 'tx-1', { categoryId: categoryData.id }),
      ).rejects.toThrow(NotFoundException);

      expect(categoryService.findOne).toHaveBeenCalledWith(userId, categoryData.id);
      expect(transactionAbstractRepository.update).not.toHaveBeenCalled();
    });

    it('throws 404 when the transaction is not synced', async () => {
      const { service, transactionAbstractRepository } = setup();
      transactionAbstractRepository.findOneSynced.mockResolvedValue(null);

      await expect(service.updateCategory(userId, 'tx-1', {})).rejects.toThrow(NotFoundException);

      expect(transactionAbstractRepository.update).not.toHaveBeenCalled();
    });
  });

  // Same as update: the rules live in the unit of work and are covered by the e2e tests.
  describe('Delete manual', () => {
    it('delegates to unitOfWork with the user and the id', async () => {
      const { service, unitOfWork } = setup();
      unitOfWork.deleteManual.mockResolvedValue(undefined);

      await service.deleteManual(userId, 'tx-1');

      expect(unitOfWork.deleteManual).toHaveBeenCalledExactlyOnceWith(userId, 'tx-1');
    });

    it.each([new NotFoundException(), new ConflictException()])(
      'propagates %s from unitOfWork',
      async (error) => {
        const { service, unitOfWork } = setup();
        unitOfWork.deleteManual.mockRejectedValue(error);

        await expect(service.deleteManual(userId, 'tx-1')).rejects.toBe(error);
      },
    );
  });

  describe('Create manual transfer', () => {
    it.each([
      ['from', AccountTypeEnum.Mono, AccountTypeEnum.Cash],
      ['to', AccountTypeEnum.Cash, AccountTypeEnum.Mono],
    ])(
      'throws 404 when the %s account is not cash and does not call unitOfWork',
      async (_side, fromType, toType) => {
        const { service, accountService, unitOfWork } = setup();

        const from = buildAccount(fromType);
        const to = buildAccount(toType);
        accountService.findOne.mockResolvedValueOnce(from).mockResolvedValueOnce(to);

        await expect(
          service.createManualTransfer(userId, {
            fromAccountId: from.id,
            toAccountId: to.id,
            amount: '100',
            operationDate: '2026-11-01T10:00:00+02:00',
          }),
        ).rejects.toThrow(NotFoundException);

        expect(unitOfWork.createManualTransfer).not.toHaveBeenCalled();
      },
    );

    it('throws 422', async () => {
      const { service, accountService, unitOfWork } = setup();

      const from = buildAccount(AccountTypeEnum.Cash);
      const to = buildAccount(AccountTypeEnum.Cash, { currencyCode: 'USD' });
      accountService.findOne.mockResolvedValueOnce(from).mockResolvedValueOnce(to);

      await expect(
        service.createManualTransfer(userId, {
          fromAccountId: from.id,
          toAccountId: to.id,
          amount: '100',
          operationDate: '2026-11-01T10:00:00+02:00',
        }),
      ).rejects.toThrow(UnprocessableEntityException);

      expect(unitOfWork.createManualTransfer).not.toHaveBeenCalled();
    });

    it('checks ownership of both accounts and passes a positive Money in their currency', async () => {
      const { service, accountService, unitOfWork } = setup();

      const from = buildAccount(AccountTypeEnum.Cash);
      const to = buildAccount(AccountTypeEnum.Cash);
      accountService.findOne.mockResolvedValueOnce(from).mockResolvedValueOnce(to);

      const body = {
        fromAccountId: from.id,
        toAccountId: to.id,
        amount: '100.50',
        operationDate: '2026-11-01T10:00:00+02:00',
      };

      await service.createManualTransfer(userId, body);

      // Both lookups are scoped to the current user: another user's account → 404 before any write
      expect(accountService.findOne).toHaveBeenNthCalledWith(1, userId, from.id);
      expect(accountService.findOne).toHaveBeenNthCalledWith(2, userId, to.id);

      expect(unitOfWork.createManualTransfer).toHaveBeenCalledOnce();
      const [passedBody, amount] = unitOfWork.createManualTransfer.mock.calls[0] as [
        typeof body,
        Money,
      ];
      expect(passedBody).toEqual(body);
      // Positive: the unit of work decides direction (decrement from, increment to)
      expect(amount.toString()).toBe('100.50');
      expect(amount.currencyCode).toBe('UAH');
    });
  });
});
