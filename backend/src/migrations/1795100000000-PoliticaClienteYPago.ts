import { MigrationInterface, QueryRunner } from 'typeorm';

export class PoliticaClienteYPago1795100000000 implements MigrationInterface {
  name = 'PoliticaClienteYPago1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."metodo_pago" AS ENUM('MERCADO_PAGO', 'EFECTIVO')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."estado_pago" AS ENUM('PENDIENTE', 'APROBADO', 'RECHAZADO')`,
    );
    await queryRunner.query(
      `CREATE TABLE "pago" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "turno_id" uuid NOT NULL, "monto" numeric(12,2), "metodo" "public"."metodo_pago" NOT NULL, "estado" "public"."estado_pago" NOT NULL, "id_preferencia_mp" character varying, "id_transaccion_mp" character varying, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "actualizado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_3543d2e1fc243ce57686d7fd220" UNIQUE ("id_transaccion_mp"), CONSTRAINT "REL_3700a3c1126c46236440b6db16" UNIQUE ("turno_id"), CONSTRAINT "chk_pago_monto" CHECK ("monto" >= 0), CONSTRAINT "PK_6be14be998d5e41f10e58c0e651" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."destinatario_politica" AS ENUM('USUARIO', 'CLIENTE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "politica_privacidad" ADD "destinatario" "public"."destinatario_politica" NOT NULL DEFAULT 'USUARIO'`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" ADD "cliente_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "politica_privacidad" DROP CONSTRAINT "UQ_13f60b9d41aef1463b472ae99b9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" ADD CONSTRAINT "chk_consentimiento_titular" CHECK ("usuario_id" IS NULL OR "cliente_id" IS NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE "politica_privacidad" ADD CONSTRAINT "uq_politica_destinatario_version" UNIQUE ("destinatario", "version")`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" ADD CONSTRAINT "FK_0c6958bc063a4f582c826d614c1" FOREIGN KEY ("cliente_id") REFERENCES "cliente"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pago" ADD CONSTRAINT "FK_3700a3c1126c46236440b6db169" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pago" DROP CONSTRAINT "FK_3700a3c1126c46236440b6db169"`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" DROP CONSTRAINT "FK_0c6958bc063a4f582c826d614c1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "politica_privacidad" DROP CONSTRAINT "uq_politica_destinatario_version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" DROP CONSTRAINT "chk_consentimiento_titular"`,
    );
    await queryRunner.query(
      `ALTER TABLE "politica_privacidad" ADD CONSTRAINT "UQ_13f60b9d41aef1463b472ae99b9" UNIQUE ("version")`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" DROP COLUMN "cliente_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "politica_privacidad" DROP COLUMN "destinatario"`,
    );
    await queryRunner.query(`DROP TYPE "public"."destinatario_politica"`);
    await queryRunner.query(`DROP TABLE "pago"`);
    await queryRunner.query(`DROP TYPE "public"."estado_pago"`);
    await queryRunner.query(`DROP TYPE "public"."metodo_pago"`);
  }
}
