import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class CreatePersonalAccessTokens1796040494229 implements MigrationInterface {
  name = 'CreatePersonalAccessTokens1796040494229';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "personal_access_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "name" text NOT NULL, "hash_token" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "last_used_at" TIMESTAMP WITH TIME ZONE, "revoked_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_hash_token_personal_access_tokens" UNIQUE ("hash_token"), CONSTRAINT "PK_personal_access_tokens" PRIMARY KEY ("id")); COMMENT ON COLUMN "personal_access_tokens"."name" IS 'Label chosen by the user, e.g. "claude-code laptop"'; COMMENT ON COLUMN "personal_access_tokens"."hash_token" IS 'SHA-256 of the raw token; the raw token is never stored'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_id_personal_access_tokens" ON "personal_access_tokens"  ("user_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "personal_access_tokens" ADD CONSTRAINT "FK_user_id_personal_access_tokens" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "personal_access_tokens" DROP CONSTRAINT "FK_user_id_personal_access_tokens"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_user_id_personal_access_tokens"`);
    await queryRunner.query(`DROP TABLE "personal_access_tokens"`);
  }
}
