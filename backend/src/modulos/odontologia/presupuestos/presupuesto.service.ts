import {
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { ahoraEnUruguay } from '../../../nucleo/agenda/disponibilidad';
import {
  EstadoPago,
  OrigenMovimiento,
  TipoMovimiento,
} from '../../../nucleo/entities/enums';
import { MovimientoFinanciero } from '../../../nucleo/entities/movimiento-financiero.entity';
import { Pago } from '../../../nucleo/entities/pago.entity';
import { aCentesimos, deCentesimos } from '../../../nucleo/finanzas/calculos';
import { TurnoService } from '../../../nucleo/turnos/turno.service';
import { EstadoPresupuesto } from '../entities/enums';
import { PagoPresupuesto } from '../entities/pago-presupuesto.entity';
import { Presupuesto } from '../entities/presupuesto.entity';
import { SesionTratamiento } from '../entities/sesion-tratamiento.entity';
import { Tratamiento } from '../entities/tratamiento.entity';
import { exigirValidos } from '../pacientes/paciente';
import { bloquearTratamiento } from '../tratamientos/bloquear-tratamiento';
import { saldoPendiente, validarMontoTotal, validarPago } from './saldo';

export type DatosPresupuesto = Record<string, unknown>;

export interface PresupuestoVista {
  montoTotal: string;
  estado: EstadoPresupuesto;
  fecha: string;
  saldoPendiente: string;
  /** Del más antiguo al más reciente, incluidos los anulados. */
  pagos: { id: string; monto: string; fecha: string; anulado: boolean }[];
}

export interface PresupuestoDeTratamiento {
  tratamiento: { id: string; nombre: string; cancelado: boolean };
  paciente: { id: string; nombre: string };
  presupuesto: PresupuestoVista | null;
  /**
   * Lo que ya se cobró por los turnos vinculados, por ejemplo al reservar en
   * línea. Se informa, no se descuenta: el saldo sale solo de los pagos parciales.
   */
  cobradoEnTurnos: string;
}

const DATOS_INVALIDOS = 'Revisá los datos del presupuesto';

function aVista(presupuesto: Presupuesto): PresupuestoVista {
  const { montoTotal, estado, fecha, pagos } = presupuesto;
  return {
    montoTotal,
    estado,
    fecha,
    saldoPendiente: deCentesimos(saldoPendiente(montoTotal, pagos)),
    pagos: [...pagos]
      .sort((a, b) => a.creadoEn.getTime() - b.creadoEn.getTime())
      .map((pago) => ({
        id: pago.id,
        monto: pago.monto,
        fecha: pago.fecha,
        anulado: pago.anuladoEn !== null,
      })),
  };
}

/** Presupuestos y pagos parciales de los tratamientos (CU 15, RF-61 a RF-63). */
@Injectable()
export class PresupuestoService implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly turnos: TurnoService,
  ) {}

  /** Las sesiones de un presupuesto aceptado no se cobran desde la agenda. */
  onModuleInit(): void {
    this.turnos.registrarCobroAparte((em, turnoIds) =>
      this.conPresupuestoAceptado(em, turnoIds),
    );
  }

  /** Todos los tratamientos del negocio con su presupuesto, si tienen. */
  async listar(
    negocioId: string,
  ): Promise<Omit<PresupuestoDeTratamiento, 'cobradoEnTurnos'>[]> {
    const tratamientos = await this.dataSource.getRepository(Tratamiento).find({
      where: { cliente: { negocioId } },
      relations: { cliente: true, presupuesto: { pagos: true } },
      order: { creadoEn: 'DESC' },
    });
    return tratamientos.map((tratamiento) => this.conPresupuesto(tratamiento));
  }

  async obtener(
    negocioId: string,
    tratamientoId: string,
  ): Promise<PresupuestoDeTratamiento> {
    const tratamiento = await this.dataSource
      .getRepository(Tratamiento)
      .findOne({
        where: { id: tratamientoId, cliente: { negocioId } },
        relations: {
          cliente: true,
          sesiones: true,
          presupuesto: { pagos: true },
        },
      });
    if (!tratamiento) {
      throw new NotFoundException('El tratamiento no existe');
    }
    const turnoIds = tratamiento.sesiones.map((sesion) => sesion.turnoId);
    const cobros = turnoIds.length
      ? await this.dataSource
          .getRepository(Pago)
          .findBy({ turnoId: In(turnoIds), estado: EstadoPago.APROBADO })
      : [];
    return {
      ...this.conPresupuesto(tratamiento),
      cobradoEnTurnos: deCentesimos(
        cobros.reduce((total, pago) => total + aCentesimos(pago.monto ?? 0), 0),
      ),
    };
  }

  /** CU 15, pasos 2 y 3 (RF-61): queda pendiente de respuesta. */
  async crear(
    negocioId: string,
    tratamientoId: string,
    datos: DatosPresupuesto,
  ): Promise<PresupuestoDeTratamiento> {
    exigirValidos(DATOS_INVALIDOS, [validarMontoTotal(datos.montoTotal)]);
    await this.dataSource.transaction(async (em) => {
      const { cancelado } = await bloquearTratamiento(
        em,
        negocioId,
        tratamientoId,
      );
      if (cancelado) {
        throw new ConflictException('El tratamiento está cancelado');
      }
      if (await em.existsBy(Presupuesto, { tratamientoId })) {
        throw new ConflictException('El tratamiento ya tiene un presupuesto');
      }
      await em.save(
        em.create(Presupuesto, {
          tratamientoId,
          montoTotal: (datos.montoTotal as number).toFixed(2),
          fecha: ahoraEnUruguay().fecha,
        }),
      );
    });
    return this.obtener(negocioId, tratamientoId);
  }

  /**
   * Cambia el costo total mientras no esté aceptado. Uno rechazado vuelve a
   * quedar pendiente de respuesta, con la fecha del día.
   */
  async cambiarMonto(
    negocioId: string,
    tratamientoId: string,
    datos: DatosPresupuesto,
  ): Promise<PresupuestoDeTratamiento> {
    exigirValidos(DATOS_INVALIDOS, [validarMontoTotal(datos.montoTotal)]);
    await this.dataSource.transaction(async (em) => {
      const presupuesto = await this.bloquear(em, negocioId, tratamientoId);
      if (presupuesto.estado === EstadoPresupuesto.ACEPTADO) {
        throw new ConflictException(
          'El presupuesto está aceptado: el costo total ya no se puede cambiar',
        );
      }
      await em.update(Presupuesto, presupuesto.id, {
        montoTotal: (datos.montoTotal as number).toFixed(2),
        estado: EstadoPresupuesto.PENDIENTE,
        fecha: ahoraEnUruguay().fecha,
      });
    });
    return this.obtener(negocioId, tratamientoId);
  }

  /** CU 15, paso 4 y 4s (RF-62): la respuesta del paciente. */
  async responder(
    negocioId: string,
    tratamientoId: string,
    estado: unknown,
  ): Promise<PresupuestoDeTratamiento> {
    exigirValidos(DATOS_INVALIDOS, [
      estado === EstadoPresupuesto.ACEPTADO ||
      estado === EstadoPresupuesto.RECHAZADO
        ? null
        : {
            campo: 'estado',
            mensaje: 'Elegí si el presupuesto se aceptó o se rechazó',
          },
    ]);
    await this.dataSource.transaction(async (em) => {
      const presupuesto = await this.bloquear(em, negocioId, tratamientoId);
      if (presupuesto.estado !== EstadoPresupuesto.PENDIENTE) {
        throw new ConflictException('El presupuesto ya tiene una respuesta');
      }
      await em.update(Presupuesto, presupuesto.id, {
        estado: estado as EstadoPresupuesto,
      });
    });
    return this.obtener(negocioId, tratamientoId);
  }

  /** CU 15, pasos 5 a 7 (RF-63): registra el pago y su ingreso (RF-41). */
  async pagar(
    negocioId: string,
    tratamientoId: string,
    datos: DatosPresupuesto,
  ): Promise<PresupuestoDeTratamiento> {
    await this.dataSource.transaction(async (em) => {
      const presupuesto = await this.bloquear(em, negocioId, tratamientoId);
      if (presupuesto.estado !== EstadoPresupuesto.ACEPTADO) {
        throw new ConflictException(
          'Solo se registran pagos de un presupuesto aceptado',
        );
      }
      exigirValidos('Revisá los datos del pago', [
        validarPago(
          datos.monto,
          saldoPendiente(presupuesto.montoTotal, presupuesto.pagos),
        ),
      ]);
      const monto = (datos.monto as number).toFixed(2);
      const { fecha } = ahoraEnUruguay();
      await em.save(
        em.create(PagoPresupuesto, {
          presupuestoId: presupuesto.id,
          monto,
          fecha,
        }),
      );
      // Sin paciente ni tratamiento: finanzas la puede ver un empleado sin
      // acceso a esos datos de salud.
      await em.save(
        em.create(MovimientoFinanciero, {
          negocioId,
          tipo: TipoMovimiento.INGRESO,
          monto,
          concepto: 'Pago parcial de presupuesto',
          fecha,
          origen: OrigenMovimiento.PAGO_PRESUPUESTO,
        }),
      );
    });
    return this.obtener(negocioId, tratamientoId);
  }

  /** Un pago cargado por error: el saldo se corrige y finanzas lo compensa. */
  async anularPago(
    negocioId: string,
    tratamientoId: string,
    pagoId: string,
  ): Promise<PresupuestoDeTratamiento> {
    await this.dataSource.transaction(async (em) => {
      const presupuesto = await this.bloquear(em, negocioId, tratamientoId);
      const pago = presupuesto.pagos.find(({ id }) => id === pagoId);
      if (!pago) {
        throw new NotFoundException('El pago no existe');
      }
      if (pago.anuladoEn) {
        throw new ConflictException('El pago ya está anulado');
      }
      await em.update(PagoPresupuesto, pago.id, { anuladoEn: new Date() });
      await em.save(
        em.create(MovimientoFinanciero, {
          negocioId,
          tipo: TipoMovimiento.GASTO,
          monto: pago.monto,
          concepto: `Anulación de un pago de presupuesto (${pago.fecha})`,
          fecha: ahoraEnUruguay().fecha,
          origen: OrigenMovimiento.ANULACION_PAGO,
        }),
      );
    });
    return this.obtener(negocioId, tratamientoId);
  }

  private conPresupuesto(
    tratamiento: Tratamiento,
  ): Omit<PresupuestoDeTratamiento, 'cobradoEnTurnos'> {
    const { id, nombre, cancelado, cliente, presupuesto } = tratamiento;
    return {
      tratamiento: { id, nombre, cancelado },
      paciente: { id: cliente.id, nombre: cliente.nombre },
      presupuesto: presupuesto ? aVista(presupuesto) : null,
    };
  }

  /** Con el tratamiento bloqueado, dos pagos a la vez no superan el saldo (CP-S6-45). */
  private async bloquear(
    em: EntityManager,
    negocioId: string,
    tratamientoId: string,
  ): Promise<Presupuesto> {
    await bloquearTratamiento(em, negocioId, tratamientoId);
    const presupuesto = await em.findOne(Presupuesto, {
      where: { tratamientoId },
      relations: { pagos: true },
    });
    if (!presupuesto) {
      throw new NotFoundException('El tratamiento no tiene un presupuesto');
    }
    return presupuesto;
  }

  private async conPresupuestoAceptado(
    em: EntityManager,
    turnoIds: string[],
  ): Promise<string[]> {
    const sesiones = await em.findBy(SesionTratamiento, {
      turnoId: In(turnoIds),
      tratamiento: { presupuesto: { estado: EstadoPresupuesto.ACEPTADO } },
    });
    return sesiones.map((sesion) => sesion.turnoId);
  }
}
