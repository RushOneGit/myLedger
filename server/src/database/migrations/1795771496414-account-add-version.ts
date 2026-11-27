import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class AccountAddVersion1795771496414 implements MigrationInterface {
  name = 'AccountAddVersion1795771496414';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" ADD "version" integer NOT NULL DEFAULT '1'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN "version"`);
  }
}
