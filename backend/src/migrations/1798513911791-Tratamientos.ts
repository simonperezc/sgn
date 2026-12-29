import { MigrationInterface, QueryRunner } from 'typeorm';

export class Tratamientos1798513911791 implements MigrationInterface {
  name = 'Tratamientos1798513911791';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tratamiento" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cliente_id" uuid NOT NULL, "nombre" character varying(100) NOT NULL, "sesiones_planificadas" integer NOT NULL, "cancelado" boolean NOT NULL DEFAULT false, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_tratamiento_sesiones" CHECK ("sesiones_planificadas" >= 1), CONSTRAINT "PK_7c6936278ad5166b0e48f18a7b1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tratamiento_cliente" ON "tratamiento"  ("cliente_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "sesion_tratamiento" ("turno_id" uuid NOT NULL, "tratamiento_id" uuid NOT NULL, CONSTRAINT "PK_74028b5ed6fa13265351749ad20" PRIMARY KEY ("turno_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_sesion_tratamiento" ON "sesion_tratamiento"  ("tratamiento_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" ADD "registrado_por_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" ADD CONSTRAINT "FK_52ae2ac156c323360cbbadd847c" FOREIGN KEY ("registrado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tratamiento" ADD CONSTRAINT "FK_d7e24f0f666872c1f17fb965331" FOREIGN KEY ("cliente_id") REFERENCES "cliente"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sesion_tratamiento" ADD CONSTRAINT "FK_74028b5ed6fa13265351749ad20" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sesion_tratamiento" ADD CONSTRAINT "FK_30c75b45f8ac69c3d789cad716e" FOREIGN KEY ("tratamiento_id") REFERENCES "tratamiento"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "sesion_tratamiento" DROP CONSTRAINT "FK_30c75b45f8ac69c3d789cad716e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sesion_tratamiento" DROP CONSTRAINT "FK_74028b5ed6fa13265351749ad20"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tratamiento" DROP CONSTRAINT "FK_d7e24f0f666872c1f17fb965331"`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" DROP CONSTRAINT "FK_52ae2ac156c323360cbbadd847c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "consentimiento_informado" DROP COLUMN "registrado_por_id"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_sesion_tratamiento"`);
    await queryRunner.query(`DROP TABLE "sesion_tratamiento"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tratamiento_cliente"`);
    await queryRunner.query(`DROP TABLE "tratamiento"`);
  }
}
