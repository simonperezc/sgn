import { MigrationInterface, QueryRunner } from 'typeorm';

export class RecordatoriosYNotificaciones1795700000000 implements MigrationInterface {
  name = 'RecordatoriosYNotificaciones1795700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."tipo_mensaje_turno" AS ENUM('RECORDATORIO_24H', 'RECORDATORIO_2H', 'CONFIRMACION', 'CAMBIO', 'CANCELACION')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."estado_mensaje_turno" AS ENUM('PENDIENTE', 'ENVIADO', 'FALLIDO', 'SIN_CANAL')`,
    );
    await queryRunner.query(
      `CREATE TABLE "mensaje_turno" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "turno_id" uuid NOT NULL, "tipo" "public"."tipo_mensaje_turno" NOT NULL, "inicio_turno" TIMESTAMP WITH TIME ZONE NOT NULL, "estado" "public"."estado_mensaje_turno" NOT NULL, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_mensaje_turno" UNIQUE ("turno_id", "tipo", "inicio_turno"), CONSTRAINT "PK_3a53ff3ba8a4686a71dccbeb25c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."tipo_notificacion" AS ENUM('CANCELACION_CLIENTE')`,
    );
    await queryRunner.query(
      `CREATE TABLE "notificacion" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "negocio_id" uuid NOT NULL, "turno_id" uuid NOT NULL, "tipo" "public"."tipo_notificacion" NOT NULL, "leida" boolean NOT NULL DEFAULT false, "creada_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_notificacion_turno_tipo" UNIQUE ("turno_id", "tipo"), CONSTRAINT "PK_b4402a54386266ca21a86420f77" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" ADD CONSTRAINT "FK_7a2a6e2e37a9b864fa0ac80b16b" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notificacion" ADD CONSTRAINT "FK_33445b8936dfa5ba275f820ab93" FOREIGN KEY ("negocio_id") REFERENCES "negocio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notificacion" ADD CONSTRAINT "FK_8915d81efd56d42dece21cc8a89" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "notificacion" DROP CONSTRAINT "FK_8915d81efd56d42dece21cc8a89"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notificacion" DROP CONSTRAINT "FK_33445b8936dfa5ba275f820ab93"`,
    );
    await queryRunner.query(
      `ALTER TABLE "mensaje_turno" DROP CONSTRAINT "FK_7a2a6e2e37a9b864fa0ac80b16b"`,
    );
    await queryRunner.query(`DROP TABLE "notificacion"`);
    await queryRunner.query(`DROP TYPE "public"."tipo_notificacion"`);
    await queryRunner.query(`DROP TABLE "mensaje_turno"`);
    await queryRunner.query(`DROP TYPE "public"."estado_mensaje_turno"`);
    await queryRunner.query(`DROP TYPE "public"."tipo_mensaje_turno"`);
  }
}
