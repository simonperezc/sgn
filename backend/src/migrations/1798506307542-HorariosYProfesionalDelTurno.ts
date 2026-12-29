import { MigrationInterface, QueryRunner } from 'typeorm';

export class HorariosYProfesionalDelTurno1798506307542 implements MigrationInterface {
  name = 'HorariosYProfesionalDelTurno1798506307542';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "profesional" ADD "horario" jsonb`);
    await queryRunner.query(`ALTER TABLE "turno" ADD "profesional_id" uuid`);
    // Los turnos existentes quedan en la agenda del dueño.
    await queryRunner.query(
      `UPDATE "turno" t SET "profesional_id" = p."id" FROM "negocio" n JOIN "profesional" p ON p."negocio_id" = n."id" AND p."usuario_id" = n."propietario_id" WHERE n."id" = t."negocio_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "turno" ALTER COLUMN "profesional_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."tipo_horario" AS ENUM('NEGOCIO', 'SEMANAL', 'FECHAS')`,
    );
    await queryRunner.query(
      `ALTER TABLE "servicio" ADD "tipo_horario" "public"."tipo_horario" NOT NULL DEFAULT 'NEGOCIO'`,
    );
    await queryRunner.query(`ALTER TABLE "servicio" ADD "horario" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "turno" ADD CONSTRAINT "FK_2c4c8d4159fdc2fc69896087f05" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "turno" DROP CONSTRAINT "FK_2c4c8d4159fdc2fc69896087f05"`,
    );
    await queryRunner.query(`ALTER TABLE "servicio" DROP COLUMN "horario"`);
    await queryRunner.query(
      `ALTER TABLE "servicio" DROP COLUMN "tipo_horario"`,
    );
    await queryRunner.query(`DROP TYPE "public"."tipo_horario"`);
    await queryRunner.query(`ALTER TABLE "turno" DROP COLUMN "profesional_id"`);
    await queryRunner.query(`ALTER TABLE "profesional" DROP COLUMN "horario"`);
  }
}
