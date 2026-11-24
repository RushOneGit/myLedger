import { randomUUID } from 'crypto';
import { userId } from './user.fixture';
import { AccountTypeEnum, type AccountEntity } from '../../src/modules/account/account.entity';
import { type CreateAccountDto } from '../../src/modules/account/dtos/create-account.dto';

export const accountCash = {
  id: randomUUID(),
  userId,
  name: `account-cash-${randomUUID()}`,
  balance: '',
  type: AccountTypeEnum.Cash,
  currencyCode: 'UAH',
  archivedFlag: false,
} as AccountEntity;

type CreateAccountBody = Partial<Record<keyof CreateAccountDto, unknown>>;

export function buildAccount(type: AccountTypeEnum, overrides?: CreateAccountBody) {
  return {
    id: randomUUID(),
    userId,
    name: `account-cash-${randomUUID()}`,
    balance: '100',
    type,
    currencyCode: 'UAH',
    archivedFlag: false,
    ...overrides,
  };
}
