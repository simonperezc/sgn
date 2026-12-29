import { MigrationInterface, QueryRunner } from 'typeorm';

export class Profesionales1798505324481 implements MigrationInterface {
  name = 'Profesionales1798505324481';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "profesional" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "negocio_id" uuid NOT NULL, "usuario_id" uuid NOT NULL, "nombre_visible" character varying(100) NOT NULL, "atiende" boolean NOT NULL, "todos_los_servicios" boolean NOT NULL DEFAULT true, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_profesional_negocio_usuario" UNIQUE ("negocio_id", "usuario_id"), CONSTRAINT "PK_907c2ab4301a282d96e2c737846" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "profesional_servicio" ("profesional_id" uuid NOT NULL, "servicio_id" uuid NOT NULL, CONSTRAINT "PK_1716921d8517bd1c9da8bc39694" PRIMARY KEY ("profesional_id", "servicio_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_754b0302a6682410126146b6f9" ON "profesional_servicio"  ("profesional_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0f871203f5719b133a0b63c21e" ON "profesional_servicio"  ("servicio_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "profesional" ADD CONSTRAINT "FK_09ad2de1b9a7cbc0d9f240a3aae" FOREIGN KEY ("negocio_id") REFERENCES "negocio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "profesional" ADD CONSTRAINT "FK_7224d144174999b8ef8e939ca8a" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "profesional_servicio" ADD CONSTRAINT "FK_754b0302a6682410126146b6f92" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "profesional_servicio" ADD CONSTRAINT "FK_0f871203f5719b133a0b63c21ef" FOREIGN KEY ("servicio_id") REFERENCES "servicio"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    // Negocios existentes: el dueño atiende turnos. Los empleados ya cargados
    // quedan sin marcar, para que nadie reciba reservas sin que el dueño lo decida.
    await queryRunner.query(
      `INSERT INTO "profesional" ("negocio_id", "usuario_id", "nombre_visible", "atiende", "creado_en") SELECT n."id", u."id", LEFT(TRIM(u."nombre"), 100), true, n."creado_en" FROM "negocio" n JOIN "usuario" u ON u."id" = n."propietario_id"`,
    );
    await queryRunner.query(
      `INSERT INTO "profesional" ("negocio_id", "usuario_id", "nombre_visible", "atiende", "creado_en") SELECT e."negocio_id", u."id", LEFT(TRIM(u."nombre"), 100), false, e."creado_en" FROM "empleado" e JOIN "usuario" u ON u."id" = e."usuario_id" ON CONFLICT ("negocio_id", "usuario_id") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "profesional_servicio" DROP CONSTRAINT "FK_0f871203f5719b133a0b63c21ef"`,
    );
    await queryRunner.query(
      `ALTER TABLE "profesional_servicio" DROP CONSTRAINT "FK_754b0302a6682410126146b6f92"`,
    );
    await queryRunner.query(
      `ALTER TABLE "profesional" DROP CONSTRAINT "FK_7224d144174999b8ef8e939ca8a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "profesional" DROP CONSTRAINT "FK_09ad2de1b9a7cbc0d9f240a3aae"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0f871203f5719b133a0b63c21e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_754b0302a6682410126146b6f9"`,
    );
    await queryRunner.query(`DROP TABLE "profesional_servicio"`);
    await queryRunner.query(`DROP TABLE "profesional"`);
  }
}
