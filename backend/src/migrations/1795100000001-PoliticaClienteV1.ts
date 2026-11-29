import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Publica la versión 1.0 de la cláusula para clientes que reservan por el
 * formulario web (CU 7, RF-30). Tiene sus propias versiones, separadas de las
 * de usuarios (RNF-15). "{negocio}" se reemplaza por el nombre del negocio al
 * mostrarla. Informa que los datos se alojan en Estados Unidos.
 *
 * La vigencia es now() + 1 microsegundo, por el mismo motivo que en la
 * versión 1.1 de la política de usuarios.
 */
export const TEXTO_CLIENTE_V1_0 = `Cláusula de consentimiento informado para clientes (versión 1.0)

Responsable: {negocio} es responsable de los datos de sus clientes. El "Sistema de gestión de negocios" (Proyecto Integrador de la Universidad ORT Uruguay) los trata por cuenta del negocio, solo para prestarle el servicio.

Finalidad: usamos tus datos para gestionar tus turnos con {negocio} (reserva, confirmación, pago, recordatorios y cancelación), identificarte como cliente por tu número de teléfono y llevar el historial de tus atenciones en el negocio.

Datos que se recaban: tu nombre, tu número de teléfono y, si la escribís, la nota de la reserva. Además, el negocio puede registrar el resultado y notas de cada atención. No escribas en la nota información que no quieras compartir con el negocio.

Dónde se guardan: tus datos se almacenan en Estados Unidos, en Microsoft Azure. Al aceptar, consentís expresamente esta transferencia internacional.

Tus derechos: podés solicitar el acceso, la rectificación, la actualización o la supresión de tus datos, y revocar este consentimiento, comunicándote con {negocio}. La revocación no afecta los tratamientos realizados antes de ella.

Si no aceptás, la reserva no se realiza y no se guarda ningún dato tuyo.

Marco legal: Ley N.º 18.331 de Protección de Datos Personales y Decreto N.º 414/009.`;

export class PoliticaClienteV11795100000001 implements MigrationInterface {
  name = 'PoliticaClienteV11795100000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "politica_privacidad" ("destinatario", "version", "texto", "vigente_desde") VALUES ('CLIENTE', $1, $2, now() + interval '1 microsecond')`,
      ['1.0', TEXTO_CLIENTE_V1_0],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "politica_privacidad" WHERE "destinatario" = 'CLIENTE' AND "version" = '1.0'`,
    );
  }
}
