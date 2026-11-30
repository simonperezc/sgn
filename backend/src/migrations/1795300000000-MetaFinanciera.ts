import { MigrationInterface, QueryRunner } from 'typeorm';

export class MetaFinanciera1795300000000 implements MigrationInterface {
  name = 'MetaFinanciera1795300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."periodo_meta" AS ENUM('SEMANAL', 'MENSUAL', 'ANUAL')`,
    );
    await queryRunner.query(
      `CREATE TABLE "meta_financiera" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "negocio_id" uuid NOT NULL, "periodo" "public"."periodo_meta" NOT NULL, "monto" numeric(12,2) NOT NULL, "actualizada_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_meta_negocio_periodo" UNIQUE ("negocio_id", "periodo"), CONSTRAINT "chk_meta_monto" CHECK ("monto" > 0), CONSTRAINT "PK_2f73b91818b8e268c16d65a6ba8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "meta_financiera" ADD CONSTRAINT "FK_42cfd9d85bc6e2fe3d6fa70ef79" FOREIGN KEY ("negocio_id") REFERENCES "negocio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "meta_financiera" DROP CONSTRAINT "FK_42cfd9d85bc6e2fe3d6fa70ef79"`,
    );
    await queryRunner.query(`DROP TABLE "meta_financiera"`);
    await queryRunner.query(`DROP TYPE "public"."periodo_meta"`);
  }
}
