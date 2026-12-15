import { MigrationInterface, QueryRunner } from 'typeorm';

export class AvisosAlCliente1795800000000 implements MigrationInterface {
  name = 'AvisosAlCliente1795800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" DROP CONSTRAINT "FK_7a2a6e2e37a9b864fa0ac80b16b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "turno" ADD "cambiado_por_negocio" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" ADD CONSTRAINT "FK_7a2a6e2e37a9b864fa0ac80b16b" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" DROP CONSTRAINT "FK_7a2a6e2e37a9b864fa0ac80b16b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "turno" DROP COLUMN "cambiado_por_negocio"`,
    );
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" ADD CONSTRAINT "FK_7a2a6e2e37a9b864fa0ac80b16b" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }
}
