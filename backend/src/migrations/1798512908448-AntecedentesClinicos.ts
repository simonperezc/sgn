import { MigrationInterface, QueryRunner } from 'typeorm';

export class AntecedentesClinicos1798512908448 implements MigrationInterface {
  name = 'AntecedentesClinicos1798512908448';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."antecedente_clinico_tipo_enum" AS ENUM('ALERGIA', 'CONDICION_PREEXISTENTE')`,
    );
    await queryRunner.query(
      `CREATE TABLE "antecedente_clinico" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cliente_id" uuid NOT NULL, "tipo" "public"."antecedente_clinico_tipo_enum" NOT NULL, "descripcion" text NOT NULL, "vigente" boolean NOT NULL DEFAULT true, "fecha_registro" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c8fe915587042a43524bd4cb3e2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_antecedente_cliente" ON "antecedente_clinico"  ("cliente_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "antecedente_clinico" ADD CONSTRAINT "FK_9f40430e43f76a7039cb7704404" FOREIGN KEY ("cliente_id") REFERENCES "cliente"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "antecedente_clinico" DROP CONSTRAINT "FK_9f40430e43f76a7039cb7704404"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_antecedente_cliente"`);
    await queryRunner.query(`DROP TABLE "antecedente_clinico"`);
    await queryRunner.query(
      `DROP TYPE "public"."antecedente_clinico_tipo_enum"`,
    );
  }
}
