import { MigrationInterface, QueryRunner } from 'typeorm';

export class Presupuestos1798516423758 implements MigrationInterface {
  name = 'Presupuestos1798516423758';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."estado_presupuesto" AS ENUM('PENDIENTE', 'ACEPTADO', 'RECHAZADO')`,
    );
    await queryRunner.query(
      `CREATE TABLE "presupuesto" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "tratamiento_id" uuid NOT NULL, "monto_total" numeric(12,2) NOT NULL, "estado" "public"."estado_presupuesto" NOT NULL DEFAULT 'PENDIENTE', "fecha" date NOT NULL, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "REL_fbaf3a485230f73a1e21749ba5" UNIQUE ("tratamiento_id"), CONSTRAINT "chk_presupuesto_monto" CHECK ("monto_total" > 0), CONSTRAINT "PK_0e1d9cc259dfa1768e29ebf9b1a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "pago_presupuesto" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "presupuesto_id" uuid NOT NULL, "monto" numeric(12,2) NOT NULL, "fecha" date NOT NULL, "anulado_en" TIMESTAMP WITH TIME ZONE, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_pago_presupuesto_monto" CHECK ("monto" > 0), CONSTRAINT "PK_c9829e5c26f1bcf1d7046c5ff2f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_pago_presupuesto" ON "pago_presupuesto"  ("presupuesto_id") `,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."origen_movimiento" ADD VALUE 'PAGO_PRESUPUESTO'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."origen_movimiento" ADD VALUE 'ANULACION_PAGO'`,
    );
    await queryRunner.query(
      `ALTER TABLE "presupuesto" ADD CONSTRAINT "FK_fbaf3a485230f73a1e21749ba55" FOREIGN KEY ("tratamiento_id") REFERENCES "tratamiento"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pago_presupuesto" ADD CONSTRAINT "FK_3b9b93a61dcaedcb8c1a217fd57" FOREIGN KEY ("presupuesto_id") REFERENCES "presupuesto"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pago_presupuesto" DROP CONSTRAINT "FK_3b9b93a61dcaedcb8c1a217fd57"`,
    );
    await queryRunner.query(
      `ALTER TABLE "presupuesto" DROP CONSTRAINT "FK_fbaf3a485230f73a1e21749ba55"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."origen_movimiento_old" AS ENUM('MANUAL', 'PAGO_TURNO', 'DEVOLUCION')`,
    );
    // Los movimientos de presupuestos quedan como manuales al volver atrás.
    await queryRunner.query(
      `UPDATE "movimiento_financiero" SET "origen" = 'MANUAL' WHERE "origen" IN ('PAGO_PRESUPUESTO', 'ANULACION_PAGO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "movimiento_financiero" ALTER COLUMN "origen" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "movimiento_financiero" ALTER COLUMN "origen" TYPE "public"."origen_movimiento_old" USING "origen"::"text"::"public"."origen_movimiento_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."origen_movimiento"`);
    await queryRunner.query(
      `ALTER TYPE "public"."origen_movimiento_old" RENAME TO "origen_movimiento"`,
    );
    await queryRunner.query(
      `ALTER TABLE "movimiento_financiero" ALTER COLUMN "origen" SET DEFAULT 'MANUAL'`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_pago_presupuesto"`);
    await queryRunner.query(`DROP TABLE "pago_presupuesto"`);
    await queryRunner.query(`DROP TABLE "presupuesto"`);
    await queryRunner.query(`DROP TYPE "public"."estado_presupuesto"`);
  }
}
