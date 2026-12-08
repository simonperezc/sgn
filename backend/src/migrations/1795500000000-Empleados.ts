import { MigrationInterface, QueryRunner } from 'typeorm';

export class Empleados1795500000000 implements MigrationInterface {
  name = 'Empleados1795500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "empleado" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "negocio_id" uuid NOT NULL, "usuario_id" uuid NOT NULL, "paneles" text array, "creado_en" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_empleado_negocio_usuario" UNIQUE ("negocio_id", "usuario_id"), CONSTRAINT "PK_d15e7688d5ed23e9fdb570b2e5d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "negocio" ADD "paneles_empleado_defecto" text array NOT NULL DEFAULT '{agenda}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "empleado" ADD CONSTRAINT "FK_e287955819bb39a4f3e38099fc1" FOREIGN KEY ("negocio_id") REFERENCES "negocio"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "empleado" ADD CONSTRAINT "FK_82d9465c3816fcbeded6c374ae9" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "empleado" DROP CONSTRAINT "FK_82d9465c3816fcbeded6c374ae9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "empleado" DROP CONSTRAINT "FK_e287955819bb39a4f3e38099fc1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "negocio" DROP COLUMN "paneles_empleado_defecto"`,
    );
    await queryRunner.query(`DROP TABLE "empleado"`);
  }
}
