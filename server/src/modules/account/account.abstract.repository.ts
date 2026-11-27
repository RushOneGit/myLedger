import { type Money } from '../../common/money';
import { type AccountEntity } from './account.entity';
import { type QueryAccountDto } from './dtos/query-account.dto';

export abstract class AccountAbstractRepository {
  abstract findAll(
    userId: string,
    query: QueryAccountDto,
  ): Promise<[data: AccountEntity[], count: number]>;
  /** `forUpdate` locks the row until the surrounding DB transaction ends (no-op outside one). */
  abstract findOne(userId: string, id: string, forUpdate?: boolean): Promise<AccountEntity | null>;
  abstract create(data: Partial<AccountEntity>): Promise<AccountEntity>;
  /**
   * Optimistic update of the user-editable fields: writes only if the row still has
   * `entity.version`, and bumps the version. Returns false if someone changed it first.
   */
  abstract update(
    entity: AccountEntity,
    data: Partial<Pick<AccountEntity, 'name' | 'archivedFlag'>>,
  ): Promise<boolean>;
  /**
   * Atomic `balance = balance + delta` (delta may be negative). Does not touch `version`:
   * the version tracks user-editable fields, so a balance change never makes a rename
   * or an archive fail with a conflict.
   */
  abstract addToBalance(id: string, delta: Money): Promise<void>;
  abstract existsActiveByName(userId: string, name: string): Promise<boolean>;
}
