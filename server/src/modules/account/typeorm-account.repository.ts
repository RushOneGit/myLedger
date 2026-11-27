import { Injectable } from '@nestjs/common';
import { AccountAbstractRepository } from './account.abstract.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { FindManyOptions, ILike, Repository } from 'typeorm';
import { AccountEntity } from './account.entity';
import { QueryAccountDto } from './dtos/query-account.dto';
import { OrderEnum } from '../../common/enums';
import { type Money } from '../../common/money';

@Injectable()
export class TypeOrmAccountRepository extends AccountAbstractRepository {
  constructor(
    @InjectRepository(AccountEntity) private readonly accountRepository: Repository<AccountEntity>,
  ) {
    super();
  }

  async findAll(
    userId: string,
    query: QueryAccountDto,
  ): Promise<[data: AccountEntity[], count: number]> {
    const where = {
      userId,
      ...(query.name ? { name: ILike(`%${query.name}%`) } : {}),
      ...(query.type ? { type: query.type } : {}),
      archivedFlag: query.archivedFlag, // DTO defaults to false: active accounts unless asked
    };
    const opt: FindManyOptions<AccountEntity> = {
      where,
      order: {
        ...(query.sort
          ? Object.fromEntries(
              query.sort.map((name: string) => name.split(':') as [string, OrderEnum]),
            )
          : { createdAt: 'DESC' }),
        id: 'ASC',
      },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    };
    return this.accountRepository.findAndCount(opt);
  }

  async findOne(
    userId: string,
    id: string,
    forUpdate: boolean = false,
  ): Promise<AccountEntity | null> {
    return this.accountRepository.findOne({
      where: {
        userId,
        id,
      },
      ...(forUpdate ? { lock: { mode: 'for_no_key_update', tables: ['accounts'] } } : {}),
    });
  }

  async create(data: Partial<AccountEntity>): Promise<AccountEntity> {
    const entity = this.accountRepository.create(data);
    return this.accountRepository.save(entity);
  }

  async update(
    entity: AccountEntity,
    data: Partial<Pick<AccountEntity, 'name' | 'archivedFlag'>>,
  ): Promise<boolean> {
    const rs = await this.accountRepository.update(
      { id: entity.id, userId: entity.userId, version: entity.version },
      data,
    );
    return !!rs.affected;
  }

  async addToBalance(id: string, delta: Money): Promise<void> {
    await this.accountRepository
      .createQueryBuilder()
      .update(AccountEntity)
      .set({
        balance: () => 'balance + :delta',
        // TypeORM appends "version = version + 1" to every UPDATE unless the version column
        // is set explicitly. Setting it to itself keeps balance changes out of the version.
        version: () => 'version',
      })
      .where('id = :id', { id })
      .setParameter('delta', delta.toString())
      .execute();
  }

  existsActiveByName(userId: string, name: string): Promise<boolean> {
    return this.accountRepository.existsBy({ userId, name, archivedFlag: false });
  }
}
