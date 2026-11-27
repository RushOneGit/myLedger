import { type INestApplication } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import request from 'supertest';
import { type App } from 'supertest/types';
import { UserEntity } from '../src/modules/user/user.entity';
import { AccountEntity } from '../src/modules/account/account.entity';
import { createApp } from './helpers/create-app';
import { createUser, type TestUser } from './helpers/create-user';
import { expectBalanceInvariant } from './helpers/expect-balance-invariant';
import { buildCreateTransaction } from './fixtures/transaction.fixture';
import {
  SourceTransactionEnum,
  TransactionEntity,
  TransactionKindEnum,
} from '../src/modules/transaction/transaction.entity';
import { randomUUID } from 'crypto';
import { TypeOrmAccountRepository } from '../src/modules/account/typeorm-account.repository';

describe('Transactions e2e', () => {
  let app: INestApplication<App>;

  let owner: TestUser;
  let stranger: TestUser;

  const accountCurrency = 'UAH';
  const accountIds: string[] = [];

  const createAccount = async (user: TestUser): Promise<string> => {
    const rs = await request(app.getHttpServer())
      .post('/api/accounts')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: `account-${randomUUID()}`, currencyCode: accountCurrency })
      .expect(201);
    const id = rs.body.id as string;
    accountIds.push(id);
    return id;
  };

  const createTransaction = async (
    user: TestUser,
    body: Record<string, unknown>,
  ): Promise<string> => {
    const rs = await request(app.getHttpServer())
      .post('/api/transactions')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send(body)
      .expect(201);
    return rs.body.id as string;
  };

  const getBalance = async (user: TestUser, id: string): Promise<string> => {
    const rs = await request(app.getHttpServer())
      .get(`/api/accounts/${id}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    return rs.body.balance as string;
  };

  const list = async (
    user: TestUser,
    query: Record<string, string>,
  ): Promise<{ ids: string[]; count: number }> => {
    const rs = await request(app.getHttpServer())
      .get('/api/transactions')
      .query(query)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .expect(200);
    return {
      ids: (rs.body.data as { id: string }[]).map((t) => t.id),
      count: rs.body.count as number,
    };
  };

  beforeAll(async () => {
    app = await createApp();

    owner = await createUser(app);
    stranger = await createUser(app);
  });

  afterAll(async () => {
    const dataSource = app.get(DataSource);
    // Children first: transactions → accounts → users (all FKs are RESTRICT).
    // Repository.delete is a hard delete, so soft-deleted rows go too.
    await dataSource.getRepository(TransactionEntity).delete({ accountId: In(accountIds) });
    await dataSource.getRepository(AccountEntity).delete({ id: In(accountIds) });
    await dataSource.getRepository(UserEntity).delete({ email: In([owner.email, stranger.email]) });

    await app.close();
  });

  describe('validation', () => {
    let accountId: string;

    beforeAll(async () => {
      accountId = await createAccount(owner);
    });

    it('valid body → 201', async () => {
      await createTransaction(owner, buildCreateTransaction(accountId));
    });

    it.each([
      ['bare date', { operationDate: '2026-11-01' }],
      ['date time without offset', { operationDate: '2026-11-01T10:00:00' }],
      ['negative amount', { amount: '-50.00' }],
      ['zero amount', { amount: '0' }],
      ['malformed amount', { amount: 'xyz' }],
      // Passes the DTO regex, rejected by Money (UAH max_scale = 2) → mapped to 400 by the filter
      ['too many decimals for UAH', { amount: '1.123' }],
      ['Transfer kind', { kind: TransactionKindEnum.Transfer }],
      ['unknown field', { balance: '1000' }],
    ])('create with %s → 400', async (_name, override) => {
      await request(app.getHttpServer())
        .post('/api/transactions')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        // Spread instead of the fixture's typed overrides: some rows send fields the DTO doesn't have.
        .send({ ...buildCreateTransaction(accountId), ...override })
        .expect(400);
    });

    it.each([
      ['from without offset', { from: '2026-11-01', to: '2026-11-02T00:00:00Z' }],
      ['from after to', { from: '2026-11-02T00:00:00Z', to: '2026-11-01T00:00:00Z' }],
      ['malformed amount', { amount: 'abc' }],
      ['removed categoryName filter', { categoryName: 'Food' }],
    ])('list with %s → 400', async (_name, query) => {
      await request(app.getHttpServer())
        .get('/api/transactions')
        .query(query)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);
    });

    it.each([
      ['get', 'get', '/api/transactions/not-a-uuid'],
      ['update', 'put', '/api/transactions/manual/not-a-uuid'],
      ['delete', 'delete', '/api/transactions/not-a-uuid'],
      ['account', 'get', '/api/accounts/not-a-uuid'],
    ] as const)('%s with non-UUID id → 400', async (_n, method, url) => {
      await request(app.getHttpServer())
        [method](url)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);
    });
  });

  describe('ownership', () => {
    let accountId: string;
    let transactionId: string;

    beforeAll(async () => {
      accountId = await createAccount(owner);
      // No categoryId → uncategorized, so the OR filter below has something to leak.
      transactionId = await createTransaction(owner, buildCreateTransaction(accountId));
    });

    it("stranger gets 404 on someone else's transaction", async () => {
      await request(app.getHttpServer())
        .get(`/api/transactions/${transactionId}`)
        .set('Authorization', `Bearer ${stranger.accessToken}`)
        .expect(404);
    });

    it("stranger can't update or delete it", async () => {
      await request(app.getHttpServer())
        .put(`/api/transactions/manual/${transactionId}`)
        .set('Authorization', `Bearer ${stranger.accessToken}`)
        .send({
          amount: '1.00',
          kind: TransactionKindEnum.Income,
          operationDate: '2026-11-01T10:00:00Z',
        })
        .expect(404);

      await request(app.getHttpServer())
        .delete(`/api/transactions/${transactionId}`)
        .set('Authorization', `Bearer ${stranger.accessToken}`)
        .expect(404);
    });

    it("stranger can't post into someone else's account", async () => {
      await request(app.getHttpServer())
        .post('/api/transactions')
        .set('Authorization', `Bearer ${stranger.accessToken}`)
        .send(buildCreateTransaction(accountId))
        .expect(404);
    });

    // Functions, because accountId is only known after beforeAll has run.
    it.each<[string, () => Record<string, string>]>([
      ['no filters', () => ({})],
      ['uncategorized=true', () => ({ uncategorized: 'true' })],
      ["the owner's accountId", () => ({ accountId })],
      ['categoryId OR uncategorized', () => ({ uncategorized: 'true', categoryId: randomUUID() })],
    ])("stranger's list with %s shows none of the owner's rows", async (_name, query) => {
      const { ids, count } = await list(stranger, query());
      expect(ids).not.toContain(transactionId);
      expect(count).toBe(0);
    });

    it('owner sees the row with uncategorized=true', async () => {
      const { ids } = await list(owner, { uncategorized: 'true', accountId });
      expect(ids).toContain(transactionId);
    });
  });

  describe('pagination', () => {
    let accountId: string;
    const created: string[] = [];

    beforeAll(async () => {
      accountId = await createAccount(owner);
      // Same operationDate on purpose: only the id tiebreaker keeps the order stable.
      for (let i = 0; i < 3; i++) {
        created.push(await createTransaction(owner, buildCreateTransaction(accountId)));
      }
    });

    it('pages with limit=1 cover every row exactly once', async () => {
      const seen: string[] = [];
      for (let page = 1; page <= 3; page++) {
        const { ids, count } = await list(owner, { accountId, limit: '1', page: String(page) });
        expect(count).toBe(3);
        expect(ids).toHaveLength(1);
        seen.push(...ids);
      }
      expect(new Set(seen).size).toBe(3);
      expect(seen.sort()).toEqual([...created].sort());
    });

    it('page past the end is empty but keeps the total count', async () => {
      const { ids, count } = await list(owner, { accountId, limit: '1', page: '4' });
      expect(ids).toEqual([]);
      expect(count).toBe(3);
    });
  });

  describe('delete', () => {
    it('owner deletes a manual transaction → 204, then it is gone', async () => {
      const accountId = await createAccount(owner);
      const id = await createTransaction(owner, buildCreateTransaction(accountId));

      await request(app.getHttpServer())
        .delete(`/api/transactions/${id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(204);

      await request(app.getHttpServer())
        .get(`/api/transactions/${id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(404);
    });
  });

  describe('Balance', () => {
    let accountId: string;

    // Exact value via the API + consistency with the transactions table via SQL.
    const expectBalance = async (expected: string): Promise<void> => {
      expect(await getBalance(owner, accountId)).toBe(expected);
      await expectBalanceInvariant(app.get(DataSource), accountId);
    };

    beforeAll(async () => {
      accountId = await createAccount(owner);
    });

    it('create → update → delete keeps balance = sum of transactions', async () => {
      await expectBalance('0');

      // Create: Expense 100 → 0 − 100
      const txId = await createTransaction(owner, {
        accountId,
        operationDate: '2026-11-19T10:00:00Z',
        amount: '100',
        kind: TransactionKindEnum.Expense,
      });
      await expectBalance('-100');

      // Update: Expense 100 → Income 30, delta = +30 − (−100) = +130 → −100 + 130
      await request(app.getHttpServer())
        .put(`/api/transactions/manual/${txId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          operationDate: '2026-11-19T11:00:00Z',
          amount: '30',
          kind: TransactionKindEnum.Income,
        })
        .expect(200);
      await expectBalance('30');

      // Delete: reverts +30 → 0 (soft-deleted row must be excluded from the sum)
      await request(app.getHttpServer())
        .delete(`/api/transactions/${txId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(204);
      await expectBalance('0');

      // Second delete: 404 and the balance is not reverted twice
      await request(app.getHttpServer())
        .delete(`/api/transactions/${txId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(404);
      await expectBalance('0');
    });
  });

  // These rules run inside the unit of work under a row lock, so they are tested here, against
  // the real DB, instead of in TransactionService unit tests (where the unit of work is a mock).
  describe('update and delete rules', () => {
    const put = (user: TestUser, id: string, body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .put(`/api/transactions/manual/${id}`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send(body);

    const del = (user: TestUser, id: string) =>
      request(app.getHttpServer())
        .delete(`/api/transactions/${id}`)
        .set('Authorization', `Bearer ${user.accessToken}`);

    const expectBalanceOf = async (accountId: string, expected: string): Promise<void> => {
      expect(await getBalance(owner, accountId)).toBe(expected);
      await expectBalanceInvariant(app.get(DataSource), accountId);
    };

    // A fresh account per row: the balance after the update is just the new signed amount,
    // which shows the delta (new effect − old effect) was applied correctly.
    it.each([
      [TransactionKindEnum.Expense, '100', TransactionKindEnum.Income, '100', '100'],
      [TransactionKindEnum.Income, '100', TransactionKindEnum.Expense, '100', '-100'],
      [TransactionKindEnum.Expense, '100', TransactionKindEnum.Expense, '150', '-150'],
      [TransactionKindEnum.Income, '100', TransactionKindEnum.Income, '150', '150'],
      [TransactionKindEnum.Expense, '100', TransactionKindEnum.Expense, '100', '-100'], // delta 0
      [TransactionKindEnum.Expense, '0.2', TransactionKindEnum.Income, '0.5', '0.5'],
    ])(
      'update %s %s → %s %s leaves balance %s',
      async (oldKind, oldAmount, newKind, newAmount, expected) => {
        const accountId = await createAccount(owner);
        const id = await createTransaction(
          owner,
          buildCreateTransaction(accountId, { kind: oldKind, amount: oldAmount }),
        );

        await put(owner, id, {
          operationDate: '2026-11-01T11:00:00Z',
          kind: newKind,
          amount: newAmount,
        }).expect(200);

        await expectBalanceOf(accountId, expected);
      },
    );

    it.each([
      [TransactionKindEnum.Expense, '-100'],
      [TransactionKindEnum.Income, '100'],
    ])('delete of an %s reverts its effect on the balance', async (kind, before) => {
      const accountId = await createAccount(owner);
      const id = await createTransaction(
        owner,
        buildCreateTransaction(accountId, { kind, amount: '100' }),
      );
      await expectBalanceOf(accountId, before);

      await del(owner, id).expect(204);

      await expectBalanceOf(accountId, '0');
    });

    it('synced transaction → 404 on update and delete, row untouched', async () => {
      const accountId = await createAccount(owner);
      // Inserted directly: there is no API to create a synced row yet (Block 3).
      // The balance is not updated here, so don't check the invariant on this account.
      const synced = await app
        .get(DataSource)
        .getRepository(TransactionEntity)
        .save({
          accountId,
          amount: '10',
          kind: TransactionKindEnum.Expense,
          source: SourceTransactionEnum.Mono,
          externalId: `fake-${randomUUID()}`,
          operationDate: new Date('2026-11-01T10:00:00Z'),
        });

      await put(owner, synced.id, {
        operationDate: '2026-11-01T11:00:00Z',
        kind: TransactionKindEnum.Expense,
        amount: '999',
      }).expect(404);
      await del(owner, synced.id).expect(404);

      const rs = await request(app.getHttpServer())
        .get(`/api/transactions/${synced.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      expect(rs.body.amount).toBe('10');
    });

    it('transfer rows → 409 on update and delete, balances unchanged', async () => {
      const fromId = await createAccount(owner);
      const toId = await createAccount(owner);
      await request(app.getHttpServer())
        .post('/api/transactions/transfers')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          fromAccountId: fromId,
          toAccountId: toId,
          amount: '25',
          operationDate: '2026-11-01T10:00:00Z',
        })
        .expect(201);
      const { ids } = await list(owner, { accountId: fromId });
      const [transferRowId] = ids;
      if (!transferRowId) throw new Error('transfer row not found');

      await put(owner, transferRowId, {
        operationDate: '2026-11-01T11:00:00Z',
        kind: TransactionKindEnum.Expense,
        amount: '1',
      }).expect(409);
      await del(owner, transferRowId).expect(409);

      expect(await getBalance(owner, fromId)).toBe('-25');
      expect(await getBalance(owner, toId)).toBe('25');
    });

    it('transaction on an archived account → 404 on update and delete', async () => {
      const accountId = await createAccount(owner);
      const id = await createTransaction(owner, buildCreateTransaction(accountId));
      await request(app.getHttpServer())
        .delete(`/api/accounts/${accountId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(204);

      await put(owner, id, {
        operationDate: '2026-11-01T11:00:00Z',
        kind: TransactionKindEnum.Income,
        amount: '1',
      }).expect(404);
      await del(owner, id).expect(404);
    });
  });

  // Lives here rather than in account.e2e.spec.ts because it needs transactions on the account,
  // and this spec's afterAll removes transactions before accounts (FK RESTRICT).
  describe('account version (optimistic locking)', () => {
    const versionOf = async (accountId: string): Promise<number> =>
      (await app.get(DataSource).getRepository(AccountEntity).findOneByOrFail({ id: accountId }))
        .version;

    // The repository on its own connection, to hold a "stale" copy between two requests
    // the way a slow request would.
    const accountRepo = () =>
      new TypeOrmAccountRepository(app.get(DataSource).getRepository(AccountEntity));

    const rename = (accountId: string) =>
      request(app.getHttpServer())
        .patch(`/api/accounts/${accountId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: `account-${randomUUID()}` });

    it('balance changes leave the version alone; a rename bumps it', async () => {
      const accountId = await createAccount(owner);
      const otherId = await createAccount(owner);
      expect(await versionOf(accountId)).toBe(1);

      const txId = await createTransaction(owner, buildCreateTransaction(accountId));
      await request(app.getHttpServer())
        .put(`/api/transactions/manual/${txId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          operationDate: '2026-11-01T11:00:00Z',
          kind: TransactionKindEnum.Income,
          amount: '7',
        })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/transactions/transfers')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          fromAccountId: accountId,
          toAccountId: otherId,
          amount: '3',
          operationDate: '2026-11-01T12:00:00Z',
        })
        .expect(201);
      await request(app.getHttpServer())
        .delete(`/api/transactions/${txId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(204);

      expect(await versionOf(accountId)).toBe(1);
      expect(await getBalance(owner, accountId)).toBe('-3.00'); // scale comes from the fixture's '50.00'

      await rename(accountId).expect(200);
      expect(await versionOf(accountId)).toBe(2);
    });

    it('a stale copy loses to a rename that committed first (no write, update returns false)', async () => {
      const accountId = await createAccount(owner);
      const stale = await app
        .get(DataSource)
        .getRepository(AccountEntity)
        .findOneByOrFail({ id: accountId });

      await rename(accountId).expect(200); // version 1 → 2

      expect(await accountRepo().update(stale, { name: `account-${randomUUID()}` })).toBe(false);
      const current = await app
        .get(DataSource)
        .getRepository(AccountEntity)
        .findOneByOrFail({ id: accountId });
      expect(current.version).toBe(2);
      expect(current.name).not.toBe(stale.name);
    });

    it('a stale copy still wins over a balance change (not a conflict)', async () => {
      const accountId = await createAccount(owner);
      const stale = await app
        .get(DataSource)
        .getRepository(AccountEntity)
        .findOneByOrFail({ id: accountId });

      // Commits between our read and our write, like the worker syncing while the user renames.
      await createTransaction(owner, buildCreateTransaction(accountId, { amount: '40' }));

      const newName = `account-${randomUUID()}`;
      expect(await accountRepo().update(stale, { name: newName })).toBe(true);

      const current = await app
        .get(DataSource)
        .getRepository(AccountEntity)
        .findOneByOrFail({ id: accountId });
      expect(current.name).toBe(newName);
      expect(current.balance).toBe('-40'); // the balance written in between is kept
      await expectBalanceInvariant(app.get(DataSource), accountId);
    });
  });
});
