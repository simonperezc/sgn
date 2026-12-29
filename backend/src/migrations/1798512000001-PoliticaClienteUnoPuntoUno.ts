import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Publica la versión 1.1 de la cláusula para clientes (CU 7 y 9, RF-30):
 * informa que el negocio puede registrar antecedentes de salud y tratamientos
 * (CU 14), que son datos sensibles. Los consentimientos anteriores siguen
 * vinculados a la 1.0 (RNF-15).
 */
export const TEXTO_CLIENTE_V1_1 = `Cláusula de consentimiento informado para clientes (versión 1.1)

Responsable: {negocio} es responsable de los datos de sus clientes. El "Sistema de gestión de negocios" (Proyecto Integrador de la Universidad ORT Uruguay) los trata por cuenta del negocio, solo para prestarle el servicio.

Finalidad: usamos tus datos para gestionar tus turnos con {negocio} (reserva, confirmación, pago, recordatorios y cancelación), identificarte como cliente por tu número de teléfono y llevar el historial de tus atenciones en el negocio.

Datos que se recaban: tu nombre, tu número de teléfono y, si la escribís, la nota de la reserva. Además, el negocio puede registrar el resultado y notas de cada atención. No escribas en la nota información que no quieras compartir con el negocio.

Datos de salud: si {negocio} es un consultorio, puede registrar tus antecedentes de salud (por ejemplo, alergias o condiciones preexistentes) y tus tratamientos, solo para atenderte. Son datos sensibles: no es obligatorio que los proporciones, los antecedentes y las notas se guardan cifrados, y solo accede a ellos el personal autorizado por el negocio. Al aceptar, consentís expresamente que se registren con ese fin.

Dónde se guardan: tus datos se almacenan en Estados Unidos, en Microsoft Azure. Al aceptar, consentís expresamente esta transferencia internacional.

Tus derechos: podés solicitar el acceso, la rectificación, la actualización o la supresión de tus datos, y revocar este consentimiento, comunicándote con {negocio}. La revocación no afecta los tratamientos realizados antes de ella.

Si no aceptás, la reserva no se realiza y no se guarda ningún dato tuyo.

Marco legal: Ley N.º 18.331 de Protección de Datos Personales y Decreto N.º 414/009.`;

export class PoliticaClienteUnoPuntoUno1798512000001 implements MigrationInterface {
  name = 'PoliticaClienteUnoPuntoUno1798512000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "politica_privacidad" ("destinatario", "version", "texto", "vigente_desde") VALUES ('CLIENTE', $1, $2, now() + interval '2 microseconds')`,
      ['1.1', TEXTO_CLIENTE_V1_1],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "politica_privacidad" WHERE "destinatario" = 'CLIENTE' AND "version" = '1.1'`,
    );
  }
}
