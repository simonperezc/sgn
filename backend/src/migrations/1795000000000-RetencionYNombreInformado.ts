import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sprint 4 (CU 7):
 * - retenido_hasta: hasta cuándo una reserva pendiente de pago en línea ocupa
 *   el horario. Vencida, deja de ocuparlo sin necesidad de una tarea programada.
 * - nombre_informado: el nombre que escribió el cliente en la reserva. La ficha
 *   existente no se sobrescribe (RNF-33).
 */
export class RetencionYNombreInformado1795000000000 implements MigrationInterface {
  name = 'RetencionYNombreInformado1795000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "turno" ADD "retenido_hasta" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "turno" ADD "nombre_informado" character varying(100)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "turno" DROP COLUMN "nombre_informado"`,
    );
    await queryRunner.query(`ALTER TABLE "turno" DROP COLUMN "retenido_hasta"`);
  }
}
