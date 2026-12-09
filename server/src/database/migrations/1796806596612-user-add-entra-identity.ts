import { type MigrationInterface, type QueryRunner } from 'typeorm';

export class UserAddEntraIdentity1796806596612 implements MigrationInterface {
  name = 'UserAddEntraIdentity1796806596612';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "entra_oid" uuid`);
    await queryRunner.query(`ALTER TABLE "users" ADD "entra_tid" uuid`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "UQ_user_entra_identity" UNIQUE ("entra_oid", "entra_tid")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_user_entra_identity"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "entra_tid"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "entra_oid"`);
  }
}
