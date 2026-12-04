import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { IsNull, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { PersonalAccessTokenEntity } from './personal-access-token.entity';
import { CreatePersonalAccessTokenDto } from './dtos/create-personal-access-token.dto';
import {
  CreatedPersonalAccessTokenDto,
  PersonalAccessTokenDto,
} from './dtos/personal-access-token-response.dto';

const TOKEN_PREFIX = 'mlg_pat_';

@Injectable()
export class PersonalAccessTokenService {
  constructor(
    @InjectRepository(PersonalAccessTokenEntity)
    private readonly personalAccessTokenRepository: Repository<PersonalAccessTokenEntity>,
  ) {}

  async list(userId: string): Promise<PersonalAccessTokenDto[]> {
    const tokens = await this.personalAccessTokenRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });

    return tokens.map((token) => ({
      id: token.id,
      name: token.name,
      createdAt: token.createdAt,
      lastUsedAt: token.lastUsedAt,
      revokedAt: token.revokedAt,
    }));
  }

  async create(
    userId: string,
    dto: CreatePersonalAccessTokenDto,
  ): Promise<CreatedPersonalAccessTokenDto> {
    // Friendly error; the partial unique index UQ_personal_access_tokens_user_id_name is the real guarantee.
    const existing = await this.personalAccessTokenRepository.findOneBy({
      userId,
      name: dto.name,
      revokedAt: IsNull(),
    });
    if (existing) {
      throw new ConflictException('Access token with this name already exists');
    }

    const rawToken = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;

    const saved = await this.personalAccessTokenRepository.save(
      this.personalAccessTokenRepository.create({
        userId,
        name: dto.name,
        hashToken: this.hashToken(rawToken),
      }),
    );

    return { id: saved.id, name: saved.name, token: rawToken };
  }

  /**
   * Turns a raw token into its owner's id, or null when the token is unknown or revoked.
   * Not exposed over HTTP: only the MCP entrypoint calls it. Never log `rawToken`.
   */
  async resolve(rawToken: string): Promise<string | null> {
    const token = await this.personalAccessTokenRepository.findOneBy({
      hashToken: this.hashToken(rawToken),
      revokedAt: IsNull(),
    });
    if (!token) return null;

    await this.personalAccessTokenRepository.update({ id: token.id }, { lastUsedAt: new Date() });

    return token.userId;
  }

  async revoke(userId: string, id: string): Promise<void> {
    // One statement: filters by owner and skips already revoked tokens, so the first revoke time is kept.
    const result = await this.personalAccessTokenRepository.update(
      { id, userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    if (!result.affected) {
      throw new NotFoundException('Access token not found');
    }
  }

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }
}
