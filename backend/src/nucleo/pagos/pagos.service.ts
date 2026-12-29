import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not } from 'typeorm';
import {
  ahoraEnUruguay,
  aMinutos,
  bloquearFechas,
  seSuperponen,
} from '../agenda/disponibilidad';
import { nombreSiHayVarios } from '../agenda/agenda-profesionales';
import { turnosQueOcupan } from '../agenda/vigencia';
import {
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  OrigenMovimiento,
  TipoMovimiento,
} from '../entities/enums';
import { MovimientoFinanciero } from '../entities/movimiento-financiero.entity';
import { Pago } from '../entities/pago.entity';
import { Profesional } from '../entities/profesional.entity';
import { Servicio } from '../entities/servicio.entity';
import { Turno } from '../entities/turno.entity';
import { MERCADO_PAGO, type MercadoPagoCliente } from './mercado-pago.cliente';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Estado de Mercado Pago → estado de nuestro pago (RF-38, RF-40). */
export function estadoDePago(estadoMp: string): EstadoPago {
  if (estadoMp === 'approved') return EstadoPago.APROBADO;
  if (
    ['rejected', 'cancelled', 'refunded', 'charged_back'].includes(estadoMp)
  ) {
    return EstadoPago.RECHAZADO;
  }
  // pending, in_process, authorized: todavía sin resultado (CP-S4-31).
  return EstadoPago.PENDIENTE;
}

/** Lo que ve el cliente al volver de Mercado Pago: solo su reserva (RNF-33). */
export interface EstadoReserva {
  reservaId: string;
  /**
   * CONFIRMADA; PENDIENTE (pago en línea sin resultado y el horario retenido);
   * NO_CONFIRMADA (pago rechazado, cancelado o vencido: el horario se liberó).
   */
  estado: 'CONFIRMADA' | 'PENDIENTE' | 'NO_CONFIRMADA';
  metodoPago: MetodoPago | null;
  estadoPago: EstadoPago | null;
  fecha: string;
  horaInicio: string;
  servicio: string;
  /** Quién lo atiende, si en el negocio atiende más de una persona. */
  profesional: string | null;
}

/** Cómo terminó un pago en línea, para avisarle al cliente (CU 9). */
export interface ResultadoPago {
  turnoId: string;
  /** PAGO_A_DEVOLVER: se aprobó tarde y el horario ya no estaba libre. */
  resultado: 'CONFIRMADO' | 'RECHAZADO' | 'PAGO_A_DEVOLVER';
}

export type OyenteDePago = (resultado: ResultadoPago) => Promise<void>;

/** Resultado de los pagos en línea (CU 8, pasos 3 y 4). */
@Injectable()
export class PagosService {
  private readonly logger = new Logger(PagosService.name);
  private readonly oyentes: OyenteDePago[] = [];

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(MERCADO_PAGO) private readonly mp: MercadoPagoCliente,
  ) {}

  /**
   * Registra a quien quiere enterarse del resultado de los pagos, por ejemplo
   * el bot. Así los pagos no dependen de la mensajería (la dependencia va del
   * bot a los pagos).
   */
  alResolverPago(oyente: OyenteDePago): void {
    this.oyentes.push(oyente);
  }

  /**
   * Procesa un pago de Mercado Pago. Consulta el pago a la API en lugar de
   * confiar en la notificación, y es idempotente: un pago aprobado se procesa
   * una sola vez (CP-S4-35).
   */
  async procesar(idPagoMp: string): Promise<void> {
    const pagoMp = await this.mp.obtenerPago(idPagoMp);
    const estado = estadoDePago(pagoMp.estado);
    if (!pagoMp.referencia || !UUID.test(pagoMp.referencia)) {
      return; // No es un pago de nuestras reservas.
    }
    if (estado === EstadoPago.PENDIENTE) {
      return;
    }

    const resultado = await this.dataSource.transaction(async (em) => {
      const pago = await em.findOne(Pago, {
        where: {
          id: pagoMp.referencia as string,
          metodo: MetodoPago.MERCADO_PAGO,
        },
        lock: { mode: 'pessimistic_write' },
      });
      // Un pago aprobado no vuelve atrás ni se registra dos veces.
      if (!pago || pago.estado === EstadoPago.APROBADO) {
        return null;
      }
      const turno = await em.findOneByOrFail(Turno, { id: pago.turnoId });
      pago.estado = estado;
      pago.idTransaccionMp = pagoMp.id;
      await em.save(pago);

      if (estado === EstadoPago.RECHAZADO) {
        // CU 8 (4a): se libera el horario. El turno sigue pendiente pero ya no
        // ocupa la agenda; si el cliente reintenta y se aprueba, se confirma.
        if (turno.estado === EstadoTurno.PENDIENTE_PAGO) {
          await em.update(Turno, turno.id, { retenidoHasta: () => 'now()' });
          return { turnoId: turno.id, resultado: 'RECHAZADO' } as const;
        }
        return null;
      }
      const final = await this.confirmar(em, turno, pago, pagoMp.monto);
      return final ? { turnoId: turno.id, resultado: final } : null;
    });
    // Después de guardar: un aviso que falla no deshace el pago.
    if (resultado) {
      for (const oyente of this.oyentes) {
        await oyente(resultado).catch((error: unknown) =>
          this.logger.warn(
            `No se pudo avisar el resultado del pago: ${String(error)}`,
          ),
        );
      }
    }
  }

  /**
   * Pago aprobado (CU 8, paso 4): confirma el turno y registra el ingreso
   * (RF-41). Si la aprobación llegó tarde y su profesional ya no está libre,
   * o el negocio lo canceló, el turno queda cancelado con el pago aprobado:
   * el negocio lo ve como pago a devolver.
   */
  private async confirmar(
    em: EntityManager,
    turno: Turno,
    pago: Pago,
    montoPagado: number,
  ): Promise<'CONFIRMADO' | 'PAGO_A_DEVOLVER' | null> {
    if (turno.estado !== EstadoTurno.PENDIENTE_PAGO) {
      return null;
    }
    await bloquearFechas(em, turno.negocioId, [turno.fecha]);
    const otros = await em.findBy(
      Turno,
      turnosQueOcupan({
        negocioId: turno.negocioId,
        fecha: turno.fecha,
        profesionalId: turno.profesionalId,
        id: Not(turno.id),
      }),
    );
    const rango = {
      inicio: aMinutos(turno.horaInicio),
      fin: aMinutos(turno.horaFin),
    };
    const ocupado = otros.some((otro) =>
      seSuperponen(rango, {
        inicio: aMinutos(otro.horaInicio),
        fin: aMinutos(otro.horaFin),
      }),
    );
    // Vencida la retención, el profesional pudo dejar de atender.
    const vencida =
      turno.retenidoHasta !== null && turno.retenidoHasta <= new Date();
    const sinProfesional =
      vencida &&
      !(await em.existsBy(Profesional, {
        id: turno.profesionalId,
        atiende: true,
      }));
    if (ocupado || sinProfesional) {
      this.logger.warn(
        `Pago aprobado de un turno cuyo horario ya no está disponible: ${turno.id}`,
      );
      await em.update(Turno, turno.id, {
        estado: EstadoTurno.CANCELADO,
        retenidoHasta: null,
      });
      return 'PAGO_A_DEVOLVER';
    }

    await em.update(Turno, turno.id, {
      estado: EstadoTurno.CONFIRMADO,
      retenidoHasta: null,
    });
    const servicio = await em.findOneByOrFail(Servicio, {
      id: turno.servicioId,
    });
    await em
      .createQueryBuilder()
      .insert()
      .into(MovimientoFinanciero)
      .values({
        negocioId: turno.negocioId,
        tipo: TipoMovimiento.INGRESO,
        monto: String(montoPagado),
        concepto: `Pago en línea: ${servicio.nombre} (${turno.fecha} ${turno.horaInicio.slice(0, 5)})`,
        fecha: ahoraEnUruguay().fecha,
        origen: OrigenMovimiento.PAGO_TURNO,
        pagoId: pago.id,
      })
      // El ingreso de un pago se registra una sola vez (CP-S4-35).
      .orIgnore()
      .execute();
    return 'CONFIRMADO';
  }

  /**
   * Estado de una reserva para la página de vuelta de Mercado Pago. Si trae el
   * id del pago, lo procesa antes (por si la notificación todavía no llegó).
   */
  async estadoReserva(
    negocioId: string,
    reservaId: string,
    idPagoMp?: unknown,
  ): Promise<EstadoReserva> {
    if (!UUID.test(negocioId) || !UUID.test(reservaId)) {
      throw new NotFoundException('No encontramos la reserva');
    }
    if (typeof idPagoMp === 'string' && /^\d{1,30}$/.test(idPagoMp)) {
      await this.procesar(idPagoMp).catch((error: unknown) =>
        this.logger.warn(
          `No se pudo consultar el pago ${idPagoMp}: ${String(error)}`,
        ),
      );
    }
    const turno = await this.dataSource.getRepository(Turno).findOne({
      where: { id: reservaId, negocioId },
      relations: { servicio: true, profesional: true },
    });
    if (!turno) {
      throw new NotFoundException('No encontramos la reserva');
    }
    const pago = await this.dataSource
      .getRepository(Pago)
      .findOneBy({ turnoId: turno.id });
    const retenido =
      turno.estado === EstadoTurno.PENDIENTE_PAGO &&
      pago?.estado === EstadoPago.PENDIENTE &&
      turno.retenidoHasta !== null &&
      turno.retenidoHasta.getTime() > Date.now();
    return {
      reservaId: turno.id,
      estado:
        turno.estado === EstadoTurno.CONFIRMADO
          ? 'CONFIRMADA'
          : retenido
            ? 'PENDIENTE'
            : 'NO_CONFIRMADA',
      metodoPago: pago?.metodo ?? null,
      estadoPago: pago?.estado ?? null,
      fecha: turno.fecha,
      horaInicio: turno.horaInicio.slice(0, 5),
      servicio: turno.servicio.nombre,
      profesional: await nombreSiHayVarios(
        this.dataSource.manager,
        negocioId,
        turno.profesional,
      ),
    };
  }
}
