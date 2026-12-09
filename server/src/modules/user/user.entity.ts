import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { AccountEntity } from '../account/account.entity';
import { CategoryEntity } from '../category/category.entity';

@Entity('users')
@Unique('UQ_email_user', ['email'])
@Unique('UQ_user_entra_identity', ['entraOid', 'entraTid'])
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToMany(() => AccountEntity, (account: AccountEntity) => account.user)
  accounts: AccountEntity[];

  @OneToMany(() => CategoryEntity, (category: CategoryEntity) => category.owner)
  categories: CategoryEntity[];

  @Column({
    name: 'email',
  })
  email: string;

  @Column({
    name: 'password_hash',
    select: false,
    nullable: true,
  })
  passwordHash: string;

  @Column({
    name: 'refresh_token',
    select: false,
    type: 'varchar',
    nullable: true,
  })
  refreshToken: string | null;

  /** Microsoft Entra object id (`oid` claim). Null for users without a linked Entra identity. */
  @Column({ name: 'entra_oid', type: 'uuid', nullable: true })
  entraOid: string | null;

  /** Microsoft Entra tenant id (`tid` claim). Paired with `entraOid`; never matched by email. */
  @Column({ name: 'entra_tid', type: 'uuid', nullable: true })
  entraTid: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
  })
  updatedAt: Date;
}
