import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class PersonalAccessTokensUniqueActiveName1796113274798 implements MigrationInterface {
  name = 'PersonalAccessTokensUniqueActiveName1796113274798';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_personal_access_tokens_user_id_name" ON "personal_access_tokens"  ("user_id", "name") WHERE "revoked_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_personal_access_tokens_user_id_name"`);
  }
}
