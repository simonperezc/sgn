import { MigrationInterface, QueryRunner } from 'typeorm';

export class MovimientoFinanciero1795200000000 implements MigrationInterface {
  name = 'MovimientoFinanciero1795200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."tipo_movimiento" AS ENUM('INGRESO', 'GASTO')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."origen_movimiento" AS ENUM('MANUAL', 'PAGO_TURNO')`,
    );
    await queryRunner.query(
      `CREATE TABLE "movimiento_financiero" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "negocio_id" uuid NOT NULL, "tipo" "public"."tipo_movimiento" NOT NULL, "monto" numeric(12,2) NOT NULL, "concepto" character varying(200) NOT NULL, "fecha" date NOT NULL, "origen" "public"."origen_movimiento" NOT NULL DEFAULT 'MANUAL', "pago_id" uuid, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "REL_7d70e032cc90ab006e9a0209b4" UNIQUE ("pago_id"), CONSTRAINT "chk_movimiento_monto" CHECK ("monto" > 0), CONSTRAINT "PK_8d091411909204e0a8f458e889f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_movimiento_negocio_fecha" ON "movimiento_financiero"  ("negocio_id", "fecha") `,
    );
    await queryRunner.query(
      `ALTER TABLE "movimiento_financiero" ADD CONSTRAINT "FK_9a00368514287c0d4f87cad01a0" FOREIGN KEY ("negocio_id") REFERENCES "negocio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "movimiento_financiero" ADD CONSTRAINT "FK_7d70e032cc90ab006e9a0209b4d" FOREIGN KEY ("pago_id") REFERENCES "pago"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "movimiento_financiero" DROP CONSTRAINT "FK_7d70e032cc90ab006e9a0209b4d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "movimiento_financiero" DROP CONSTRAINT "FK_9a00368514287c0d4f87cad01a0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_movimiento_negocio_fecha"`,
    );
    await queryRunner.query(`DROP TABLE "movimiento_financiero"`);
    await queryRunner.query(`DROP TYPE "public"."origen_movimiento"`);
    await queryRunner.query(`DROP TYPE "public"."tipo_movimiento"`);
  }
}
