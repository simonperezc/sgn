import { MigrationInterface, QueryRunner } from 'typeorm';

export class CierresYAusencias1798510425612 implements MigrationInterface {
  name = 'CierresYAusencias1798510425612';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "ausencia_profesional" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "profesional_id" uuid NOT NULL, "desde" date NOT NULL, "hasta" date NOT NULL, "hora_inicio" TIME, "hora_fin" TIME, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_7be7b712cdec86aa91738956286" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cierre_negocio" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "negocio_id" uuid NOT NULL, "desde" date NOT NULL, "hasta" date NOT NULL, "descripcion" character varying(100), "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_2bc611f360273b553f785df971f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "ausencia_profesional" ADD CONSTRAINT "FK_6969c05681853ff96cb06b8bdb6" FOREIGN KEY ("profesional_id") REFERENCES "profesional"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cierre_negocio" ADD CONSTRAINT "FK_a5de89e111415d821714e184103" FOREIGN KEY ("negocio_id") REFERENCES "negocio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cierre_negocio" DROP CONSTRAINT "FK_a5de89e111415d821714e184103"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ausencia_profesional" DROP CONSTRAINT "FK_6969c05681853ff96cb06b8bdb6"`,
    );
    await queryRunner.query(`DROP TABLE "cierre_negocio"`);
    await queryRunner.query(`DROP TABLE "ausencia_profesional"`);
  }
}
