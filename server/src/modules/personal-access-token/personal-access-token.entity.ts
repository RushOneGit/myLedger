import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { UserEntity } from '../user/user.entity';

@Entity('personal_access_tokens')
@Unique('UQ_hash_token_personal_access_tokens', ['hashToken'])
@Index('IDX_user_id_personal_access_tokens', ['userId'])
@Index('UQ_personal_access_tokens_user_id_name', ['userId', 'name'], {
  unique: true,
  where: '"revoked_at" IS NULL',
})
export class PersonalAccessTokenEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    name: 'user_id',
    type: 'uuid',
  })
  userId: string;
  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
  })
  user: UserEntity;

  @Column({
    name: 'name',
    type: 'text',
    comment: 'Label chosen by the user, e.g. "claude-code laptop"',
  })
  name: string;

  @Column({
    name: 'hash_token',
    type: 'text',
    select: false,
    comment: 'SHA-256 of the raw token; the raw token is never stored',
  })
  hashToken: string;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
  })
  createdAt: Date;

  @Column({
    name: 'last_used_at',
    type: 'timestamptz',
    nullable: true,
  })
  lastUsedAt: Date | null;

  @Column({
    name: 'revoked_at',
    type: 'timestamptz',
    nullable: true,
  })
  revokedAt: Date | null;
}
