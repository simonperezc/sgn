import { MigrationInterface, QueryRunner } from 'typeorm';

export class ConversacionBot1795600000000 implements MigrationInterface {
  name = 'ConversacionBot1795600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "conversacion_bot" ("canal" character varying(20) NOT NULL, "chat_id" character varying(64) NOT NULL, "negocio_id" uuid, "paso" character varying(30) NOT NULL DEFAULT 'INICIO', "datos" jsonb NOT NULL DEFAULT '{}', "ultima_actualizacion" bigint, "actualizada_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_f93cf26ceac32c2f197d0d8da65" PRIMARY KEY ("canal", "chat_id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversacion_bot" ADD CONSTRAINT "FK_7b9cd63c812c095415c3ea7fcc4" FOREIGN KEY ("negocio_id") REFERENCES "negocio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "conversacion_bot" DROP CONSTRAINT "FK_7b9cd63c812c095415c3ea7fcc4"`,
    );
    await queryRunner.query(`DROP TABLE "conversacion_bot"`);
  }
}
