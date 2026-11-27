/**
 * Demo seed: one fake user with accounts, categories and ~6 months of FAKE transactions.
 *
 *   npm run seed            (from server/, needs `docker compose up -d` + migrations applied)
 *
 * - Idempotent: wipes ONLY the demo user's rows, then recreates them. Other users are untouched.
 * - Deterministic content (seeded PRNG), but dates are relative to "now",
 *   so "last 30 days" filters always return something.
 * - Balances are computed with Money (no floats) and written in the same DB transaction
 *   as the rows, so `accounts.balance == sum of transactions` holds after seeding.
 * - Refuses to run when NODE_ENV=prod.
 *
 * All data here is invented. Never put real financial data in this file (CLAUDE.md, Security).
 */
import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { type EntityManager } from 'typeorm';
import dataSource from '../data-source';
import { Money, type Currency } from '../../common/money';
import { signedAmount } from '../../common/money/signed-amount';
import { EnvironmentEnum } from '../../common/enums';
import { UserEntity } from '../../modules/user/user.entity';
import { AccountEntity, AccountTypeEnum } from '../../modules/account/account.entity';
import { CategoryEntity, CategoryKindEnum } from '../../modules/category/category.entity';
import { CurrencyEntity } from '../../modules/currency/currency.entity';
import {
  SourceTransactionEnum,
  TransactionEntity,
  TransactionKindEnum,
} from '../../modules/transaction/transaction.entity';

export const DEMO_EMAIL = 'demo@myledger.local';
export const DEMO_PASSWORD = 'demo-password-123';

const DAYS_OF_HISTORY = 180;

// ---------- deterministic randomness ----------

/** mulberry32: tiny seeded PRNG, so every run produces the same amounts and descriptions. */
function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = prng(20261127);
const int = (min: number, max: number): number => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(items: readonly T[]): T => {
  const item = items[int(0, items.length - 1)];
  if (item === undefined) throw new Error('pick() from empty list');
  return item;
};

/**
 * Integer minor units → decimal string ("12345", 2 → "123.45").
 * Pure integer/string work: money never goes through a float.
 */
function fromMinor(units: number, scale: number): string {
  if (scale === 0) return String(units);
  const padded = String(units).padStart(scale + 1, '0');
  return `${padded.slice(0, -scale)}.${padded.slice(-scale)}`;
}

/** A moment `daysAgo` days before now at a random time of day (stored as timestamptz/UTC). */
function momentDaysAgo(daysAgo: number): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(int(6, 20), int(0, 59), int(0, 59), 0);
  return d;
}

// ---------- seed plan ----------

type AccountKey =
  | 'monoBlack'
  | 'monoUsd'
  | 'wallet'
  | 'stash'
  | 'cashUsd'
  | 'binanceUsdt'
  | 'binanceBtc'
  | 'oldEur';
type CategoryKey =
  | 'groceries'
  | 'cafes'
  | 'transport'
  | 'utilities'
  | 'rent'
  | 'health'
  | 'fun'
  | 'shopping'
  | 'travel'
  | 'salary'
  | 'freelance'
  | 'cashback'
  | 'oldHobby';

const ACCOUNTS: Record<
  AccountKey,
  {
    name: string;
    type: AccountTypeEnum;
    currencyCode: string;
    externalId?: string;
    archived?: boolean;
  }
> = {
  monoBlack: {
    name: 'Mono Black',
    type: AccountTypeEnum.Mono,
    currencyCode: 'UAH',
    externalId: 'demo-mono-black',
  },
  monoUsd: {
    name: 'Mono USD',
    type: AccountTypeEnum.Mono,
    currencyCode: 'USD',
    externalId: 'demo-mono-usd',
  },
  wallet: { name: 'Wallet', type: AccountTypeEnum.Cash, currencyCode: 'UAH' },
  stash: { name: 'Home stash', type: AccountTypeEnum.Cash, currencyCode: 'UAH' },
  cashUsd: { name: 'Dollar envelope', type: AccountTypeEnum.Cash, currencyCode: 'USD' },
  binanceUsdt: {
    name: 'Binance USDT',
    type: AccountTypeEnum.Binance,
    currencyCode: 'USDT',
    externalId: 'demo-binance-usdt',
  },
  binanceBtc: {
    name: 'Binance BTC',
    type: AccountTypeEnum.Binance,
    currencyCode: 'BTC',
    externalId: 'demo-binance-btc',
  },
  oldEur: { name: 'Old EUR cash', type: AccountTypeEnum.Cash, currencyCode: 'EUR', archived: true },
};

const CATEGORIES: Record<
  CategoryKey,
  { name: string; kind: CategoryKindEnum; archived?: boolean }
> = {
  groceries: { name: 'Groceries', kind: CategoryKindEnum.Expense },
  cafes: { name: 'Cafes & restaurants', kind: CategoryKindEnum.Expense },
  transport: { name: 'Transport', kind: CategoryKindEnum.Expense },
  utilities: { name: 'Utilities', kind: CategoryKindEnum.Expense },
  rent: { name: 'Rent', kind: CategoryKindEnum.Expense },
  health: { name: 'Health', kind: CategoryKindEnum.Expense },
  fun: { name: 'Entertainment', kind: CategoryKindEnum.Expense },
  shopping: { name: 'Shopping', kind: CategoryKindEnum.Expense },
  travel: { name: 'Travel', kind: CategoryKindEnum.Expense },
  salary: { name: 'Salary', kind: CategoryKindEnum.Income },
  freelance: { name: 'Freelance', kind: CategoryKindEnum.Income },
  cashback: { name: 'Cashback', kind: CategoryKindEnum.Income },
  oldHobby: { name: 'Photography (old)', kind: CategoryKindEnum.Expense, archived: true },
};

/** Fake merchants with plausible MCC codes. */
const MERCHANTS: Record<
  string,
  { category: CategoryKey; mcc: string; names: string[]; min: number; max: number }
> = {
  groceries: {
    category: 'groceries',
    mcc: '5411',
    names: ['Silpo', 'ATB', 'Novus', 'Fora'],
    min: 8000,
    max: 220000,
  },
  cafes: {
    category: 'cafes',
    mcc: '5814',
    names: ['Coffee Point', 'Lviv Croissants', 'Puzata Hata'],
    min: 6500,
    max: 85000,
  },
  transport: {
    category: 'transport',
    mcc: '4121',
    names: ['Uklon', 'Bolt', 'Metro top-up'],
    min: 2000,
    max: 32000,
  },
  health: {
    category: 'health',
    mcc: '5912',
    names: ['Apteka ANC', 'Pharmacy D.S.'],
    min: 9000,
    max: 120000,
  },
  fun: {
    category: 'fun',
    mcc: '7832',
    names: ['Multiplex', 'Steam', 'Concert.ua'],
    min: 15000,
    max: 140000,
  },
  shopping: {
    category: 'shopping',
    mcc: '5651',
    names: ['Rozetka', 'Epicentr', 'Comfy'],
    min: 30000,
    max: 600000,
  },
};

// ---------- builder ----------

interface Ctx {
  currencies: Map<string, Currency>;
  accounts: Record<AccountKey, AccountEntity>;
  categories: Record<CategoryKey, CategoryEntity>;
  rows: Partial<TransactionEntity>[];
  balances: Map<string, Money>;
  seq: number;
}

function money(ctx: Ctx, amount: string, currencyCode: string): Money {
  const currency = ctx.currencies.get(currencyCode);
  if (!currency) throw new Error(`Unknown currency ${currencyCode}: run migrations first`);
  return Money.of(amount, currency); // throws on bad format / too many decimals
}

function applyToBalance(ctx: Ctx, accountId: string, delta: Money): void {
  const current = ctx.balances.get(accountId) ?? Money.zero(delta.currency);
  ctx.balances.set(accountId, current.add(delta));
}

function addTx(
  ctx: Ctx,
  key: AccountKey,
  t: {
    kind: TransactionKindEnum.Income | TransactionKindEnum.Expense;
    amount: string;
    daysAgo: number;
    description: string;
    category?: CategoryKey | null;
    mcc?: string;
    categoryManual?: boolean;
    original?: { amount: string; currencyCode: string };
    deleted?: boolean;
  },
): void {
  const account = ctx.accounts[key];
  const amount = money(ctx, t.amount, account.currencyCode);
  if (t.original) money(ctx, t.original.amount, t.original.currencyCode); // validate only

  const source =
    account.type === AccountTypeEnum.Mono
      ? SourceTransactionEnum.Mono
      : account.type === AccountTypeEnum.Binance
        ? SourceTransactionEnum.Binance
        : SourceTransactionEnum.Manual;
  const synced = source !== SourceTransactionEnum.Manual;
  ctx.seq += 1;

  ctx.rows.push({
    id: randomUUID(),
    accountId: account.id,
    amount: amount.toString(),
    kind: t.kind,
    operationDate: momentDaysAgo(t.daysAgo),
    description: t.description,
    categoryId: t.category ? ctx.categories[t.category].id : null,
    categoryManual: t.categoryManual ?? false,
    mcc: t.mcc ?? null,
    originalAmount: t.original?.amount ?? null,
    originalCurrencyCode: t.original?.currencyCode ?? null,
    source,
    // Synced rows always have an external id (UNIQUE(account_id, external_id) dedups re-imports).
    externalId: synced ? `demo-${source.toLowerCase()}-${String(ctx.seq).padStart(5, '0')}` : null,
    rawPayload: synced ? { fake: true, seed: 'demo' } : null,
    ...(t.deleted ? { deletedAt: momentDaysAgo(Math.max(t.daysAgo - 1, 0)) } : {}),
  });

  // A soft-deleted row no longer counts towards the balance.
  if (!t.deleted) applyToBalance(ctx, account.id, signedAmount(t.kind, amount));
}

/** Same shape as UnitOfWork.createManualTransfer: two Transfer rows pointing at each other. */
function addTransfer(
  ctx: Ctx,
  from: AccountKey,
  to: AccountKey,
  amountStr: string,
  daysAgo: number,
): void {
  const fromAcc = ctx.accounts[from];
  const toAcc = ctx.accounts[to];
  if (fromAcc.currencyCode !== toAcc.currencyCode) throw new Error('Transfer needs one currency');
  const amount = money(ctx, amountStr, fromAcc.currencyCode);
  const operationDate = momentDaysAgo(daysAgo);
  const fromId = randomUUID();
  const toId = randomUUID();

  const common = {
    amount: amount.toString(),
    kind: TransactionKindEnum.Transfer,
    source: SourceTransactionEnum.Manual,
    operationDate,
    description: `Transfer ${fromAcc.name} → ${toAcc.name}`,
  };
  // transferPairId is set after insert (self-FK, the partner row must exist first).
  ctx.rows.push({ ...common, id: fromId, accountId: fromAcc.id, transferPairId: toId });
  ctx.rows.push({ ...common, id: toId, accountId: toAcc.id, transferPairId: fromId });

  applyToBalance(ctx, fromAcc.id, amount.negate());
  applyToBalance(ctx, toAcc.id, amount);
}

function buildTransactions(ctx: Ctx): void {
  const months = Math.floor(DAYS_OF_HISTORY / 30);

  // Monthly: salary, rent, utilities, cashback, cash withdrawals and a stash transfer.
  for (let m = 0; m < months; m++) {
    const base = m * 30;
    addTx(ctx, 'monoBlack', {
      kind: TransactionKindEnum.Income,
      amount: fromMinor(int(6500000, 7000000), 2),
      daysAgo: base + 25,
      description: 'Salary, Demo Company LLC',
      category: 'salary',
    });
    addTx(ctx, 'monoBlack', {
      kind: TransactionKindEnum.Expense,
      amount: '18000.00',
      daysAgo: base + 24,
      description: 'Rent transfer to landlord',
      category: 'rent',
      mcc: '4829',
    });
    addTx(ctx, 'monoBlack', {
      kind: TransactionKindEnum.Expense,
      amount: fromMinor(int(150000, 420000), 2),
      daysAgo: base + 20,
      description: 'Utilities, Kyivteploenergo (fake)',
      category: 'utilities',
      mcc: '4900',
    });
    addTx(ctx, 'monoBlack', {
      kind: TransactionKindEnum.Income,
      amount: fromMinor(int(5000, 40000), 2),
      daysAgo: base + 2,
      description: 'Cashback',
      category: 'cashback',
    });
    // ATM withdrawal: expense on the card, income in the wallet (different sources, not a manual transfer).
    const atm = fromMinor(int(20, 50) * 10000, 2);
    addTx(ctx, 'monoBlack', {
      kind: TransactionKindEnum.Expense,
      amount: atm,
      daysAgo: base + 15,
      description: 'ATM withdrawal',
      mcc: '6011',
    });
    addTx(ctx, 'wallet', {
      kind: TransactionKindEnum.Income,
      amount: atm,
      daysAgo: base + 15,
      description: 'Cash from ATM',
    });
    addTransfer(ctx, 'wallet', 'stash', fromMinor(int(5, 15) * 10000, 2), base + 14);
  }

  // Daily-ish card spending, some deliberately uncategorized.
  const merchantKeys = Object.keys(MERCHANTS);
  for (let day = 0; day < DAYS_OF_HISTORY; day++) {
    const count = int(0, 2);
    for (let i = 0; i < count; i++) {
      const merchant = MERCHANTS[pick(merchantKeys)];
      if (!merchant) continue;
      const uncategorized = rand() < 0.12;
      addTx(ctx, 'monoBlack', {
        kind: TransactionKindEnum.Expense,
        amount: fromMinor(int(merchant.min, merchant.max), 2),
        daysAgo: day,
        description: pick(merchant.names),
        category: uncategorized ? null : merchant.category,
        mcc: merchant.mcc,
      });
    }
  }

  // Synced rows whose category the user changed by hand (rules must not overwrite them).
  addTx(ctx, 'monoBlack', {
    kind: TransactionKindEnum.Expense,
    amount: '1299.00',
    daysAgo: 40,
    description: 'Rozetka',
    category: 'fun',
    mcc: '5651',
    categoryManual: true,
  });

  // Paid abroad: account currency UAH, original currency PLN / EUR.
  addTx(ctx, 'monoBlack', {
    kind: TransactionKindEnum.Expense,
    amount: '2134.56',
    daysAgo: 62,
    description: 'Hotel Krakow (fake)',
    category: 'travel',
    mcc: '7011',
    original: { amount: '205.00', currencyCode: 'PLN' },
  });
  addTx(ctx, 'monoBlack', {
    kind: TransactionKindEnum.Expense,
    amount: '540.30',
    daysAgo: 61,
    description: 'Pierogi bar (fake)',
    category: 'cafes',
    mcc: '5812',
    original: { amount: '51.90', currencyCode: 'PLN' },
  });

  // Mono USD card: freelance income and a few subscriptions.
  for (let m = 0; m < months; m++) {
    addTx(ctx, 'monoUsd', {
      kind: TransactionKindEnum.Income,
      amount: fromMinor(int(40000, 150000), 2),
      daysAgo: m * 30 + 10,
      description: 'Freelance invoice (fake client)',
      category: 'freelance',
    });
    addTx(ctx, 'monoUsd', {
      kind: TransactionKindEnum.Expense,
      amount: '20.00',
      daysAgo: m * 30 + 5,
      description: 'Some AI subscription',
      category: 'fun',
      mcc: '5734',
    });
    addTx(ctx, 'monoUsd', {
      kind: TransactionKindEnum.Expense,
      amount: '9.99',
      daysAgo: m * 30 + 7,
      description: 'Music streaming',
      category: 'fun',
      mcc: '5815',
    });
  }

  // Wallet (manual cash): small purchases.
  for (let day = 1; day < DAYS_OF_HISTORY; day += int(2, 5)) {
    addTx(ctx, 'wallet', {
      kind: TransactionKindEnum.Expense,
      amount: fromMinor(int(2000, 45000), 2),
      daysAgo: day,
      description: pick(['Market', 'Bakery', 'Shawarma', 'Parking', 'Flowers']),
      category: pick<CategoryKey | null>(['groceries', 'cafes', 'transport', null]),
    });
  }
  // A manual row the user deleted: soft-deleted, excluded from the balance.
  addTx(ctx, 'wallet', {
    kind: TransactionKindEnum.Expense,
    amount: '777.00',
    daysAgo: 3,
    description: 'Typo, deleted',
    category: 'shopping',
    deleted: true,
  });

  // Dollar envelope.
  addTx(ctx, 'cashUsd', {
    kind: TransactionKindEnum.Income,
    amount: '1500',
    daysAgo: 170,
    description: 'Savings',
  });
  addTx(ctx, 'cashUsd', {
    kind: TransactionKindEnum.Income,
    amount: '300',
    daysAgo: 90,
    description: 'Gift',
  });
  addTx(ctx, 'cashUsd', {
    kind: TransactionKindEnum.Expense,
    amount: '250',
    daysAgo: 60,
    description: 'Exchange for the trip',
    category: 'travel',
  });

  // Binance USDT: deposits, P2P sells, small fees with 8 decimals.
  for (let m = 0; m < months; m++) {
    addTx(ctx, 'binanceUsdt', {
      kind: TransactionKindEnum.Income,
      amount: fromMinor(int(10000000000, 50000000000), 8),
      daysAgo: m * 30 + 12,
      description: 'Deposit USDT (TRC20)',
    });
    addTx(ctx, 'binanceUsdt', {
      kind: TransactionKindEnum.Expense,
      amount: fromMinor(int(100000, 300000), 8),
      daysAgo: m * 30 + 12,
      description: 'Network fee',
    });
  }
  addTx(ctx, 'binanceUsdt', {
    kind: TransactionKindEnum.Expense,
    amount: '150.00000000',
    daysAgo: 33,
    description: 'P2P sell',
  });

  // Binance BTC: a few small buys with satoshi precision.
  for (let m = 0; m < months; m += 2) {
    addTx(ctx, 'binanceBtc', {
      kind: TransactionKindEnum.Income,
      amount: fromMinor(int(50000, 400000), 8),
      daysAgo: m * 30 + 8,
      description: 'Buy BTC (DCA)',
    });
  }

  // Archived account with history (archived, not deleted).
  addTx(ctx, 'oldEur', {
    kind: TransactionKindEnum.Income,
    amount: '200.00',
    daysAgo: 175,
    description: 'Leftover from trip',
  });
  addTx(ctx, 'oldEur', {
    kind: TransactionKindEnum.Expense,
    amount: '200.00',
    daysAgo: 160,
    description: 'Exchanged',
  });
}

// ---------- persistence ----------

async function wipeDemoUser(manager: EntityManager): Promise<void> {
  const existing = await manager.findOneBy(UserEntity, { email: DEMO_EMAIL });
  if (!existing) return;
  const accountIds = `(SELECT id FROM accounts WHERE user_id = $1)`;
  // Break transfer pairs first: the self-FK would otherwise block the delete.
  await manager.query(
    `UPDATE transactions SET transfer_pair_id = NULL WHERE account_id IN ${accountIds}`,
    [existing.id],
  );
  // Raw SQL so soft-deleted rows go too.
  await manager.query(`DELETE FROM transactions WHERE account_id IN ${accountIds}`, [existing.id]);
  await manager.query(`DELETE FROM accounts WHERE user_id = $1`, [existing.id]);
  await manager.query(`DELETE FROM categories WHERE owner_id = $1`, [existing.id]);
  await manager.query(`DELETE FROM users WHERE id = $1`, [existing.id]);
}

async function seed(manager: EntityManager): Promise<Ctx> {
  await wipeDemoUser(manager);

  const currencyRows = await manager.find(CurrencyEntity);
  const currencies = new Map<string, Currency>(
    currencyRows.map((c) => [c.code, { code: c.code, maxScale: c.maxScale }]),
  );

  const user = await manager.save(
    manager.create(UserEntity, {
      email: DEMO_EMAIL,
      passwordHash: await argon2.hash(DEMO_PASSWORD),
    }),
  );

  const accounts = {} as Record<AccountKey, AccountEntity>;
  for (const [key, a] of Object.entries(ACCOUNTS) as [
    AccountKey,
    (typeof ACCOUNTS)[AccountKey],
  ][]) {
    accounts[key] = await manager.save(
      manager.create(AccountEntity, {
        userId: user.id,
        name: a.name,
        type: a.type,
        currencyCode: a.currencyCode,
        externalId: a.externalId ?? null,
        archivedFlag: a.archived ?? false,
      }),
    );
  }

  const categories = {} as Record<CategoryKey, CategoryEntity>;
  for (const [key, c] of Object.entries(CATEGORIES) as [
    CategoryKey,
    (typeof CATEGORIES)[CategoryKey],
  ][]) {
    categories[key] = await manager.save(
      manager.create(CategoryEntity, {
        ownerId: user.id,
        name: c.name,
        kind: c.kind,
        archivedFlag: c.archived ?? false,
      }),
    );
  }

  const ctx: Ctx = { currencies, accounts, categories, rows: [], balances: new Map(), seq: 0 };
  buildTransactions(ctx);

  // Insert without transfer_pair_id, then link the pairs (self-FK needs both rows to exist).
  const pairs = ctx.rows
    .filter((r) => r.transferPairId)
    .map((r) => ({ id: r.id, pair: r.transferPairId }));
  const rows = ctx.rows.map((r) => ({ ...r, transferPairId: null }));
  await manager.save(TransactionEntity, rows, { chunk: 200 });
  for (const p of pairs) {
    await manager.update(TransactionEntity, { id: p.id }, { transferPairId: p.pair });
  }

  for (const account of Object.values(accounts)) {
    const balance = ctx.balances.get(account.id);
    await manager.update(
      AccountEntity,
      { id: account.id },
      { balance: balance ? balance.toString() : '0' },
    );
  }

  return ctx;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === EnvironmentEnum.Prod) {
    throw new Error('Refusing to seed demo data with NODE_ENV=prod');
  }

  await dataSource.initialize();
  try {
    // One DB transaction: either the whole demo dataset exists, or none of it.
    const ctx = await dataSource.transaction((manager) => seed(manager));

    console.log(`Seeded demo user ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
    console.log(`  transactions: ${String(ctx.rows.length)}`);
    for (const account of Object.values(ctx.accounts)) {
      const balance = ctx.balances.get(account.id)?.toString() ?? '0';
      console.log(
        `  ${account.name.padEnd(16)} ${balance} ${account.currencyCode}${account.archivedFlag ? ' (archived)' : ''}`,
      );
    }
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
