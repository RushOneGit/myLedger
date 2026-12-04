import { ApiProperty } from '@nestjs/swagger';

/** One item of GET /me/access-tokens. Never contains the token or its hash. */
export class PersonalAccessTokenDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'claude-code laptop' })
  name: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty({ type: Date, nullable: true })
  lastUsedAt: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  revokedAt: Date | null;
}

/** Response of POST /me/access-tokens: the only time the raw token is ever returned. */
export class CreatedPersonalAccessTokenDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'claude-code laptop' })
  name: string;

  @ApiProperty({
    example: 'mlg_pat_bssFE3S1ZiQIbmW4OppAB5GlHkH-ak8pMPuR5E2titY',
    description: 'Shown once. Only its hash is stored, so it cannot be retrieved again.',
  })
  token: string;
}
