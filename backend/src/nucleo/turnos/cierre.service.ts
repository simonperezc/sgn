import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  LessThanOrEqual,
} from 'typeorm';
import { ahoraEnUruguay } from '../agenda/disponibilidad';
import {
  EstadoPago,
  EstadoTurno,
  MetodoPago,
  OrigenMovimiento,
  ResultadoTurno,
  TipoMovimiento,
} from '../entities/enums';
import { MovimientoFinanciero } from '../entities/movimiento-financiero.entity';
import { Negocio } from '../entities/negocio.entity';
import { Pago } from '../entities/pago.entity';
import { Servicio } from '../entities/servicio.entity';
import { Turno } from '../entities/turno.entity';
import type { ErrorCampo } from '../negocios/negocio.validacion';
import {
  precioAGuardar,
  validarPrecio,
} from '../servicios/servicio.validacion';
import { enLaAgendaDe } from '../agenda/agenda-profesionales';
import { aVista, TurnoService, type TurnoVista } from './turno.service';

const MAX_NOTA_CIERRE = 1000;

export type DatosCierre = Record<string, unknown>;

function invalido(campos: ErrorCampo[]): BadRequestException {
  return new BadRequestException({
    message: 'Revisá los datos del cierre',
    campos,
  });
}

/** CP-S4-66: solo "realizado" o "no asistió". */
export function validarResultado(valor: unknown): ErrorCampo | null {
  return Object.values(ResultadoTurno).includes(valor as ResultadoTurno)
    ? null
    : {
        campo: 'resultado',
        mensaje: 'Elegí el resultado: realizado o no asistió',
      };
}

/** La nota de cierre es opcional (CP-S4-65). */
export function validarNotaCierre(valor: unknown): ErrorCampo | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  return typeof valor === 'string' && valor.length <= MAX_NOTA_CIERRE
    ? null
    : {
        campo: 'nota',
        mensaje: `La nota no puede superar los ${MAX_NOTA_CIERRE} caracteres`,
      };
}

function notaOpcional(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
}

/** Ya empezó: un turno se puede cerrar desde su hora de inicio (hora de Uruguay). */
function yaEmpezo(turno: Turno): boolean {
  const ahora = ahoraEnUruguay();
  return (
    turno.fecha < ahora.fecha ||
    (turno.fecha === ahora.fecha && turno.horaInicio.slice(0, 5) <= ahora.hora)
  );
}

/**
 * Cierre de turnos e historial (CU 22, RF-86 a RF-88), pendientes de cierre y
 * registro del cobro en efectivo desde el turno. El log de auditoría (RF-82)
 * se agrega en el Sprint 8 y el cifrado de la nota (RNF-32) quedó pospuesto.
 */
@Injectable()
export class CierreService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly turnos: TurnoService,
  ) {}

  /** CU 22, pasos 3 a 6. */
  async cerrar(
    negocio: Negocio,
    turnoId: string,
    datos: DatosCierre,
    soloDe?: string,
  ): Promise<TurnoVista> {
    const errores = [
      validarResultado(datos.resultado),
      validarNotaCierre(datos.nota),
    ].filter((error) => error !== null);
    if (errores.length > 0) {
      throw invalido(errores);
    }
    await this.dataSource.transaction(async (em) => {
      const turno = await this.delNegocio(em, negocio.id, turnoId, soloDe);
      if (turno.resultado !== null) {
        throw new ConflictException({
          message:
            'El turno ya está cerrado. Solo podés editar la nota de cierre.',
          motivo: 'YA_CERRADO',
        });
      }
      if (turno.estado !== EstadoTurno.CONFIRMADO) {
        // CP-S4-68: cancelados y pendientes de pago no se cierran.
        throw new ConflictException({
          message: 'Solo se pueden cerrar turnos confirmados.',
          motivo: 'NO_CONFIRMADO',
        });
      }
      if (!yaEmpezo(turno)) {
        // CU 22 (1a), CP-S4-67.
        throw new ConflictException({
          message: 'Solo pueden cerrarse turnos cuya fecha y hora ya pasaron.',
          motivo: 'AUN_NO_OCURRIO',
        });
      }
      turno.resultado = datos.resultado as ResultadoTurno;
      turno.notaCierre = notaOpcional(datos.nota);
      turno.fechaCierre = new Date();
      await em.save(turno);
    });
    return this.turnos.vista(turnoId);
  }

  /** CU 22 (1b): de un turno cerrado solo se edita la nota (CP-S4-69, CP-S4-70). */
  async editarNota(
    negocio: Negocio,
    turnoId: string,
    datos: DatosCierre,
    soloDe?: string,
  ): Promise<TurnoVista> {
    if ('resultado' in datos) {
      throw invalido([
        {
          campo: 'resultado',
          mensaje: 'El resultado de un turno cerrado no se puede cambiar',
        },
      ]);
    }
    const error = validarNotaCierre(datos.nota);
    if (error) {
      throw invalido([error]);
    }
    await this.dataSource.transaction(async (em) => {
      const turno = await this.delNegocio(em, negocio.id, turnoId, soloDe);
      if (turno.resultado === null) {
        throw new ConflictException({
          message: 'El turno todavía no está cerrado.',
          motivo: 'NO_CERRADO',
        });
      }
      turno.notaCierre = notaOpcional(datos.nota);
      await em.save(turno);
    });
    return this.turnos.vista(turnoId);
  }

  /** Turnos confirmados que ya empezaron y no se cerraron, del más antiguo al más reciente. */
  async pendientes(negocioId: string, soloDe?: string): Promise<TurnoVista[]> {
    const candidatos = await this.dataSource.getRepository(Turno).find({
      where: {
        negocioId,
        ...enLaAgendaDe(soloDe),
        estado: EstadoTurno.CONFIRMADO,
        resultado: IsNull(),
        fecha: LessThanOrEqual(ahoraEnUruguay().fecha),
      },
      relations: { cliente: true, servicio: true, profesional: true },
      order: { fecha: 'ASC', horaInicio: 'ASC' },
    });
    const turnos = candidatos.filter(yaEmpezo);
    const pagos = turnos.length
      ? await this.dataSource
          .getRepository(Pago)
          .findBy({ turnoId: In(turnos.map((turno) => turno.id)) })
      : [];
    const porTurno = new Map(pagos.map((pago) => [pago.turnoId, pago]));
    const aparte = await this.turnos.conCobroAparte(
      turnos.map((turno) => turno.id),
    );
    return turnos.map((turno) =>
      aVista(turno, porTurno.get(turno.id), null, aparte.has(turno.id)),
    );
  }

  /**
   * Registra el cobro en efectivo de un turno (reserva en efectivo o turno
   * manual) y crea el ingreso (RF-41). El monto es el del pago o el precio del
   * servicio, salvo que se indique otro.
   */
  async cobrar(
    negocio: Negocio,
    turnoId: string,
    datos: DatosCierre,
    soloDe?: string,
  ): Promise<TurnoVista> {
    const indicado = datos.monto;
    if (indicado !== undefined && indicado !== null && indicado !== '') {
      const error = validarPrecio(indicado);
      if (error) {
        throw invalido([
          { campo: 'monto', mensaje: error.mensaje.replace('precio', 'monto') },
        ]);
      }
    }
    await this.dataSource.transaction(async (em) => {
      const turno = await this.delNegocio(em, negocio.id, turnoId, soloDe);
      if (turno.estado !== EstadoTurno.CONFIRMADO) {
        throw new ConflictException({
          message:
            turno.estado === EstadoTurno.CANCELADO
              ? 'El turno está cancelado.'
              : 'El turno tiene un pago en línea en curso.',
          motivo: 'NO_COBRABLE',
        });
      }
      const pago = await em.findOne(Pago, {
        where: { turnoId: turno.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (pago?.estado === EstadoPago.APROBADO) {
        throw new ConflictException({
          message: 'El turno ya está cobrado.',
          motivo: 'YA_COBRADO',
        });
      }
      if (pago?.metodo === MetodoPago.MERCADO_PAGO) {
        throw new ConflictException({
          message: 'Este turno se paga en línea.',
          motivo: 'NO_COBRABLE',
        });
      }
      if ((await this.turnos.conCobroAparte([turno.id], em)).size > 0) {
        throw new ConflictException({
          message:
            'Este turno es parte de un tratamiento con presupuesto aceptado: registrá el pago en el presupuesto.',
          motivo: 'COBRO_APARTE',
        });
      }
      const servicio = await em.findOneByOrFail(Servicio, {
        id: turno.servicioId,
      });
      const monto = precioAGuardar(indicado) ?? pago?.monto ?? servicio.precio;
      if (monto === null) {
        throw invalido([
          { campo: 'monto', mensaje: 'Ingresá el monto cobrado' },
        ]);
      }

      const cobrado = await em.save(
        pago
          ? Object.assign(pago, { estado: EstadoPago.APROBADO, monto })
          : em.create(Pago, {
              turnoId: turno.id,
              metodo: MetodoPago.EFECTIVO,
              estado: EstadoPago.APROBADO,
              monto,
            }),
      );
      await em.save(
        em.create(MovimientoFinanciero, {
          negocioId: negocio.id,
          tipo: TipoMovimiento.INGRESO,
          monto,
          concepto: `Cobro en efectivo: ${servicio.nombre} (${turno.fecha} ${turno.horaInicio.slice(0, 5)})`,
          fecha: ahoraEnUruguay().fecha,
          origen: OrigenMovimiento.PAGO_TURNO,
          pagoId: cobrado.id,
        }),
      );
    });
    return this.turnos.vista(turnoId);
  }

  /**
   * RF-100: registra que el negocio devolvió el pago de un turno cancelado
   * (pago a devolver). El pago pasa a DEVUELTO y, si había generado un
   * ingreso, se registra un gasto por el mismo monto: los ingresos de pagos
   * no se editan. La devolución en sí se hace fuera del sistema (Mercado Pago
   * o en mano).
   */
  async devolver(
    negocio: Negocio,
    turnoId: string,
    soloDe?: string,
  ): Promise<TurnoVista> {
    await this.dataSource.transaction(async (em) => {
      const turno = await this.delNegocio(em, negocio.id, turnoId, soloDe);
      const pago = await em.findOne(Pago, {
        where: { turnoId: turno.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        turno.estado !== EstadoTurno.CANCELADO ||
        pago?.estado !== EstadoPago.APROBADO
      ) {
        throw new ConflictException({
          message:
            pago?.estado === EstadoPago.DEVUELTO
              ? 'La devolución ya está registrada.'
              : 'Este turno no tiene un pago a devolver.',
          motivo: 'SIN_PAGO_A_DEVOLVER',
        });
      }
      pago.estado = EstadoPago.DEVUELTO;
      await em.save(pago);
      const ingreso = await em.findOneBy(MovimientoFinanciero, {
        pagoId: pago.id,
        tipo: TipoMovimiento.INGRESO,
      });
      if (ingreso) {
        const servicio = await em.findOneByOrFail(Servicio, {
          id: turno.servicioId,
        });
        await em.save(
          em.create(MovimientoFinanciero, {
            negocioId: negocio.id,
            tipo: TipoMovimiento.GASTO,
            monto: ingreso.monto,
            concepto: `Devolución: ${servicio.nombre} (${turno.fecha} ${turno.horaInicio.slice(0, 5)})`,
            fecha: ahoraEnUruguay().fecha,
            origen: OrigenMovimiento.DEVOLUCION,
          }),
        );
      }
    });
    return this.turnos.vista(turnoId);
  }

  /**
   * RNF-7 (CP-S4-74): un turno de otro negocio responde como inexistente; para
   * un empleado que atiende, también el de otro profesional (CP-S6-85).
   */
  private async delNegocio(
    em: EntityManager,
    negocioId: string,
    turnoId: string,
    soloDe?: string,
  ): Promise<Turno> {
    const turno = await em.findOne(Turno, {
      where: { id: turnoId, negocioId, ...enLaAgendaDe(soloDe) },
      lock: { mode: 'pessimistic_write' },
    });
    if (!turno) {
      throw new NotFoundException('El turno no existe');
    }
    return turno;
  }
}
