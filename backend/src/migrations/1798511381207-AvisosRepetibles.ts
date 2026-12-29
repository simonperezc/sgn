import { MigrationInterface, QueryRunner } from 'typeorm';

export class AvisosRepetibles1798511381207 implements MigrationInterface {
  name = 'AvisosRepetibles1798511381207';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" DROP CONSTRAINT "uq_mensaje_turno"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_recordatorio_turno" ON "mensaje_turno"  ("turno_id", "tipo", "inicio_turno") WHERE tipo IN ('RECORDATORIO_24H', 'RECORDATORIO_2H')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_recordatorio_turno"`);
    // La restricción anterior no admite avisos repetidos: queda el último.
    await queryRunner.query(
      `DELETE FROM "mensaje_turno" viejo USING "mensaje_turno" nuevo WHERE viejo."turno_id" = nuevo."turno_id" AND viejo."tipo" = nuevo."tipo" AND viejo."inicio_turno" = nuevo."inicio_turno" AND (viejo."creado_en", viejo."id") < (nuevo."creado_en", nuevo."id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" ADD CONSTRAINT "uq_mensaje_turno" UNIQUE ("turno_id", "tipo", "inicio_turno")`,
    );
  }
}
