import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RF-100: estado DEVUELTO del pago y origen DEVOLUCION de los movimientos.
 * PostgreSQL no permite quitar valores de un enum: la vuelta atrás los deja.
 */
export class Devoluciones1795900000000 implements MigrationInterface {
  name = 'Devoluciones1795900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."estado_pago" ADD VALUE IF NOT EXISTS 'DEVUELTO'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."origen_movimiento" ADD VALUE IF NOT EXISTS 'DEVOLUCION'`,
    );
  }

  public async down(): Promise<void> {
    // Sin cambios: los valores de un enum no se pueden quitar sin recrearlo.
  }
}
