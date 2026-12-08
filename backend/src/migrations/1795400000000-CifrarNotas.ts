import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  cifrar,
  claveDelEntorno,
  descifrar,
  estaCifrado,
} from '../config/cifrado';

/** Columnas de texto que pasan a guardarse cifradas (RNF-32). */
const COLUMNAS: { tabla: string; columnas: string[] }[] = [
  { tabla: 'turno', columnas: ['nota_cierre', 'nota_cliente'] },
  { tabla: 'cliente', columnas: ['notas'] },
];

/**
 * Cifra las notas ya guardadas (RNF-32). Necesita CLAVE_CIFRADO, la misma
 * que usa la aplicación. Es idempotente: los valores ya cifrados se saltean.
 */
export class CifrarNotas1795400000000 implements MigrationInterface {
  name = 'CifrarNotas1795400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const clave = claveDelEntorno();
    await this.transformar(queryRunner, (valor) =>
      estaCifrado(valor) ? valor : cifrar(valor, clave),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const clave = claveDelEntorno();
    await this.transformar(queryRunner, (valor) => descifrar(valor, clave));
  }

  private async transformar(
    queryRunner: QueryRunner,
    cambio: (valor: string) => string,
  ): Promise<void> {
    for (const { tabla, columnas } of COLUMNAS) {
      for (const columna of columnas) {
        const filas = (await queryRunner.query(
          `SELECT "id", "${columna}" AS "valor" FROM "${tabla}" WHERE "${columna}" IS NOT NULL`,
        )) as { id: string; valor: string }[];
        for (const { id, valor } of filas) {
          const nuevo = cambio(valor);
          if (nuevo !== valor) {
            await queryRunner.query(
              `UPDATE "${tabla}" SET "${columna}" = $1 WHERE "id" = $2`,
              [nuevo, id],
            );
          }
        }
      }
    }
  }
}
