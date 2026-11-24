import { ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { accountCash, buildAccount } from '../../../test/fixtures/account.fixture';
import { userId } from '../../../test/fixtures/user.fixture';
import { Money } from '../../common/money';
import { AccountTypeEnum } from '../account/account.entity';
import { TransactionKindEnum } from './transaction.entity';
import { TransactionService } from './transaction.service';
import { randomUUID } from 'node:crypto';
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

  describe('Update manual', () => {
    it('throws 404 when the transaction is not manual (findOneManual returns null)', async () => {
      const { service, transactionAbstractRepository, unitOfWork } = setup();
      transactionAbstractRepository.findOneManual.mockResolvedValue(null);

      await expect(
        service.updateManual(userId, 'tx-1', {
          operationDate: '2026-11-01T10:00:00+02:00',
          categoryId: categoryData.id,
          amount: '100',
          kind: TransactionKindEnum.Income,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(transactionAbstractRepository.findOneManual).toHaveBeenCalledWith('tx-1', userId);
      expect(unitOfWork.updateManual).not.toHaveBeenCalled();
    });
    it.each([
      [TransactionKindEnum.Expense, '100', TransactionKindEnum.Income, '100', '200'],
      [TransactionKindEnum.Income, '100', TransactionKindEnum.Expense, '100', '-200'],
      [TransactionKindEnum.Expense, '100', TransactionKindEnum.Expense, '150', '-50'],
      [TransactionKindEnum.Income, '100', TransactionKindEnum.Income, '150', '50'],
      [TransactionKindEnum.Expense, '100', TransactionKindEnum.Expense, '100', '0'],
      [TransactionKindEnum.Expense, '0.2', TransactionKindEnum.Income, '0.5', '0.7'],
    ])('%s %s -> %s %s gives %s', async (oldKind, oldAmount, newKind, newAmount, deltaResult) => {
      const { service, transactionAbstractRepository, unitOfWork } = setup();
      const id = `tx-${randomUUID()}`;
      transactionAbstractRepository.findOneManual.mockResolvedValue({
        id,
        accountId: accountCash.id,
        kind: oldKind,
        amount: oldAmount,
      });

      await service.updateManual(userId, id, {
        operationDate: '2026-11-01T10:00:00+02:00',
        amount: newAmount,
        kind: newKind,
      });

      expect(unitOfWork.updateManual).toHaveBeenCalledOnce();
      const delta = unitOfWork.updateManual.mock.calls[0]?.[4] as Money;

      expect(delta.toString()).toBe(deltaResult);
    });
    it('throws 409', async () => {
      const { service, transactionAbstractRepository, unitOfWork } = setup();
      transactionAbstractRepository.findOneManual.mockResolvedValue({
        id: 'tx-1',
        accountId: accountCash.id,
        kind: TransactionKindEnum.Transfer,
        amount: '100',
      });

      await expect(
        service.updateManual(userId, 'tx-1', {
          operationDate: '2026-11-01T10:00:00+02:00',
          categoryId: categoryData.id,
          amount: '100',
          kind: TransactionKindEnum.Expense,
        }),
      ).rejects.toThrow(ConflictException);

      expect(unitOfWork.updateManual).not.toHaveBeenCalled();
    });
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

  describe('Delete manual', () => {
    it.each([
      [TransactionKindEnum.Expense, '100', '-100'],
      [TransactionKindEnum.Income, '100', '100'],
    ])(
      "passes the %s's signed effect to unitOfWork (it decrements it)",
      async (kind, amount, deltaResult) => {
        const { service, transactionAbstractRepository, unitOfWork } = setup();
        const id = `tx-${randomUUID()}`;
        transactionAbstractRepository.findOneManual.mockResolvedValue({
          id,
          accountId: accountCash.id,
          amount,
          kind,
        });
        unitOfWork.deleteManual.mockResolvedValue(true);

        await service.deleteManual(userId, id);

        expect(unitOfWork.deleteManual).toHaveBeenCalledOnce();
        const delta = unitOfWork.deleteManual.mock.calls[0]?.[2] as Money;
        expect(delta.toString()).toBe(deltaResult);
      },
    );

    it('throws 404 when unitOfWork.deleteManual returns false', async () => {
      const { service, transactionAbstractRepository, unitOfWork } = setup();
      transactionAbstractRepository.findOneManual.mockResolvedValue({
        id: 'tx-1',
        accountId: accountCash.id,
        amount: '100',
        kind: TransactionKindEnum.Expense,
      });
      unitOfWork.deleteManual.mockResolvedValue(false);

      await expect(service.deleteManual(userId, 'tx-1')).rejects.toThrow(NotFoundException);
    });

    it('throws 404 when the transaction is not manual and does not call unitOfWork', async () => {
      const { service, transactionAbstractRepository, unitOfWork } = setup();
      transactionAbstractRepository.findOneManual.mockResolvedValue(null);

      await expect(service.deleteManual(userId, 'tx-1')).rejects.toThrow(NotFoundException);

      expect(unitOfWork.deleteManual).not.toHaveBeenCalled();
    });

    it('throws 409', async () => {
      const { service, transactionAbstractRepository, unitOfWork } = setup();
      transactionAbstractRepository.findOneManual.mockResolvedValue({
        id: 'tx-1',
        accountId: accountCash.id,
        kind: TransactionKindEnum.Transfer,
        amount: '100',
      });

      await expect(service.deleteManual(userId, 'tx-1')).rejects.toThrow(ConflictException);

      expect(unitOfWork.deleteManual).not.toHaveBeenCalled();
    });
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
