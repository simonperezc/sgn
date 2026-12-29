import type { ErrorCampo } from '../../../nucleo/negocios/negocio.validacion';
import { aCentesimos } from '../../../nucleo/finanzas/calculos';
import { validarMonto } from '../../../nucleo/finanzas/finanzas.validacion';
import { EstadoPresupuesto } from '../entities/enums';
import type { PagoPresupuesto } from '../entities/pago-presupuesto.entity';
import type { Presupuesto } from '../entities/presupuesto.entity';

/** El costo total sigue las mismas reglas que los montos de finanzas (CP-S6-28). */
export function validarMontoTotal(valor: unknown): ErrorCampo | null {
  const error = validarMonto(valor);
  return error ? { ...error, campo: 'montoTotal' } : null;
}

/** Costo total menos los pagos sin anular, en centésimos enteros (CP-S6-44). */
export function saldoPendiente(
  montoTotal: string,
  pagos: Pick<PagoPresupuesto, 'monto' | 'anuladoEn'>[],
): number {
  return pagos
    .filter((pago) => pago.anuladoEn === null)
    .reduce(
      (saldo, pago) => saldo - aCentesimos(pago.monto),
      aCentesimos(montoTotal),
    );
}

/** CU 15 (5a): el pago debe ser válido y no superar el saldo. */
export function validarPago(
  monto: unknown,
  saldoEnCentesimos: number,
): ErrorCampo | null {
  const error = validarMonto(monto);
  if (error) {
    return error;
  }
  if (saldoEnCentesimos <= 0) {
    return {
      campo: 'monto',
      mensaje: 'El presupuesto no tiene saldo pendiente',
    };
  }
  return aCentesimos(monto as number) > saldoEnCentesimos
    ? { campo: 'monto', mensaje: 'El pago supera el saldo pendiente' }
    : null;
}

/** Lo que falta pagar del tratamiento: nada si no tiene presupuesto o se rechazó. */
export function saldoDelTratamiento(
  presupuesto: Pick<Presupuesto, 'estado' | 'montoTotal' | 'pagos'> | null,
): number {
  return !presupuesto || presupuesto.estado === EstadoPresupuesto.RECHAZADO
    ? 0
    : saldoPendiente(presupuesto.montoTotal, presupuesto.pagos);
}
