import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModuleOptions } from '@nestjs/throttler';

/** Pedidos por minuto y por IP a las rutas públicas (RNF-11). */
export const LIMITE_PUBLICO = 60;

/** Reservas por minuto y por IP (POST), más estricto que las consultas. */
export const LIMITE_RESERVAS = 10;

export const OPCIONES_LIMITE: ThrottlerModuleOptions = {
  throttlers: [{ ttl: 60_000, limit: LIMITE_PUBLICO }],
  errorMessage:
    'Hiciste demasiados pedidos seguidos. Esperá un minuto y volvé a intentarlo.',
};

/**
 * IP del cliente para contar sus pedidos. Azure App Service agrega el puerto a
 * la IP en X-Forwarded-For ("1.2.3.4:5678"); sin quitarlo, cada conexión
 * contaría aparte.
 */
export function ipDelCliente(ip: string | undefined): string {
  const valor = ip ?? '';
  return (
    /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(valor)?.[1] ??
    /^\[(.+)\]:\d+$/.exec(valor)?.[1] ??
    valor
  );
}

/** Límite de pedidos por IP para el formulario público de reserva. */
@Injectable()
export class LimitePeticionesGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, unknown>): Promise<string> {
    return Promise.resolve(ipDelCliente(req.ip as string | undefined));
  }
}
