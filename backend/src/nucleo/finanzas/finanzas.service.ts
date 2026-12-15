import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Between, DataSource, IsNull, Not } from 'typeorm';
import { ahoraEnUruguay } from '../agenda/disponibilidad';
import {
  OrigenMovimiento,
  PeriodoMeta,
  TipoMovimiento,
} from '../entities/enums';
import { MetaFinanciera } from '../entities/meta-financiera.entity';
import { MovimientoFinanciero } from '../entities/movimiento-financiero.entity';
import { Turno } from '../entities/turno.entity';
import type { ErrorCampo } from '../negocios/negocio.validacion';
import { validarFecha } from '../turnos/turno.validacion';
import {
  estadisticasDelPeriodo,
  type Estadisticas,
  progresoDeMeta,
  rangoDelPeriodo,
  totalesDelPeriodo,
  type Totales,
} from './calculos';
import {
  esPeriodo,
  validarConcepto,
  validarFechaMovimiento,
  validarMonto,
  validarTipo,
} from './finanzas.validacion';

export type DatosFinanzas = Record<string, unknown>;

export interface MovimientoVista {
  id: string;
  tipo: TipoMovimiento;
  monto: string;
  concepto: string;
  fecha: string;
  origen: OrigenMovimiento;
  /** Solo los cargados a mano se editan o eliminan; los de pagos, no. */
  editable: boolean;
}

export interface MetaVista {
  periodo: PeriodoMeta;
  monto: string;
}

export interface ResumenFinanzas extends Totales {
  periodo: PeriodoMeta;
  desde: string;
  hasta: string;
  /** Meta del tipo de período consultado y su progreso (RF-48); nula si no se definió. */
  meta: (MetaVista & { porcentaje: number; cumplida: boolean }) | null;
  movimientos: MovimientoVista[];
  estadisticas: Estadisticas;
}

function aVista(movimiento: MovimientoFinanciero): MovimientoVista {
  return {
    id: movimiento.id,
    tipo: movimiento.tipo,
    monto: movimiento.monto,
    concepto: movimiento.concepto,
    fecha: movimiento.fecha,
    origen: movimiento.origen,
    editable: movimiento.origen === OrigenMovimiento.MANUAL,
  };
}

function exigirValidos(errores: (ErrorCampo | null)[]): void {
  const campos = errores.filter((error) => error !== null);
  if (campos.length > 0) {
    throw new BadRequestException({ message: 'Revisá los datos', campos });
  }
}

const NO_EXISTE = () => new NotFoundException('El movimiento no existe');

/** Panel de finanzas (CU 12): movimientos, metas, resumen y estadísticas del período. */
@Injectable()
export class FinanzasService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Resumen del período que contiene la fecha (por defecto, el mes en curso):
   * totales, meta con su progreso, movimientos y estadísticas (RF-48 a RF-51, RF-92).
   */
  async resumen(
    negocioId: string,
    periodo: unknown,
    fecha: unknown,
  ): Promise<ResumenFinanzas> {
    const tipo = periodo === undefined ? PeriodoMeta.MENSUAL : periodo;
    if (!esPeriodo(tipo)) {
      throw new BadRequestException(
        'El período debe ser SEMANAL, MENSUAL o ANUAL',
      );
    }
    const dia = fecha === undefined ? ahoraEnUruguay().fecha : fecha;
    if (validarFecha(dia)) {
      throw new BadRequestException('La fecha no es válida');
    }
    const rango = rangoDelPeriodo(tipo, dia as string);
    const entre = Between(rango.desde, rango.hasta);

    const [movimientos, meta, turnos] = await Promise.all([
      this.dataSource.getRepository(MovimientoFinanciero).find({
        where: { negocioId, fecha: entre },
        order: { fecha: 'DESC', creadoEn: 'DESC' },
      }),
      this.dataSource
        .getRepository(MetaFinanciera)
        .findOneBy({ negocioId, periodo: tipo }),
      // RNF-7 (CP-S4-63): solo los turnos cerrados de este negocio.
      this.dataSource.getRepository(Turno).find({
        where: { negocioId, fecha: entre, resultado: Not(IsNull()) },
        relations: { servicio: true },
      }),
    ]);
    const totales = totalesDelPeriodo(movimientos, rango);
    return {
      periodo: tipo,
      ...rango,
      ...totales,
      meta: meta
        ? {
            periodo: meta.periodo,
            monto: meta.monto,
            ...progresoDeMeta(meta.monto, totales.ingresos),
          }
        : null,
      movimientos: movimientos.map(aVista),
      estadisticas: estadisticasDelPeriodo(
        turnos.map((turno) => ({
          clienteId: turno.clienteId,
          servicio: turno.servicio.nombre,
          resultado: turno.resultado,
          fecha: turno.fecha,
        })),
        rango,
      ),
    };
  }

  /** CU 12, paso 2 (RF-45, RF-46). */
  async crear(
    negocioId: string,
    datos: DatosFinanzas,
  ): Promise<MovimientoVista> {
    exigirValidos([
      validarTipo(datos.tipo),
      validarMonto(datos.monto),
      validarConcepto(datos.concepto),
      validarFechaMovimiento(datos.fecha),
    ]);
    const repositorio = this.dataSource.getRepository(MovimientoFinanciero);
    const movimiento = await repositorio.save(
      repositorio.create({
        negocioId,
        tipo: datos.tipo as TipoMovimiento,
        monto: (datos.monto as number).toFixed(2),
        concepto: (datos.concepto as string).trim(),
        fecha: datos.fecha as string,
        origen: OrigenMovimiento.MANUAL,
      }),
    );
    return aVista(movimiento);
  }

  async actualizar(
    negocioId: string,
    movimientoId: string,
    datos: DatosFinanzas,
  ): Promise<MovimientoVista> {
    exigirValidos([
      'tipo' in datos ? validarTipo(datos.tipo) : null,
      'monto' in datos ? validarMonto(datos.monto) : null,
      'concepto' in datos ? validarConcepto(datos.concepto) : null,
      'fecha' in datos ? validarFechaMovimiento(datos.fecha) : null,
    ]);
    const movimiento = await this.manual(negocioId, movimientoId);
    if ('tipo' in datos) movimiento.tipo = datos.tipo as TipoMovimiento;
    if ('monto' in datos) movimiento.monto = (datos.monto as number).toFixed(2);
    if ('concepto' in datos)
      movimiento.concepto = (datos.concepto as string).trim();
    if ('fecha' in datos) movimiento.fecha = datos.fecha as string;
    return aVista(
      await this.dataSource
        .getRepository(MovimientoFinanciero)
        .save(movimiento),
    );
  }

  async eliminar(negocioId: string, movimientoId: string): Promise<void> {
    const movimiento = await this.manual(negocioId, movimientoId);
    await this.dataSource
      .getRepository(MovimientoFinanciero)
      .remove(movimiento);
  }

  async metas(negocioId: string): Promise<MetaVista[]> {
    const metas = await this.dataSource.getRepository(MetaFinanciera).find({
      where: { negocioId },
    });
    const orden = Object.values(PeriodoMeta);
    return metas
      .sort((a, b) => orden.indexOf(a.periodo) - orden.indexOf(b.periodo))
      .map((meta) => ({ periodo: meta.periodo, monto: meta.monto }));
  }

  /** CU 12, paso 3 (RF-47): una meta por tipo de período; definirla de nuevo la reemplaza. */
  async definirMeta(
    negocioId: string,
    periodo: string,
    datos: DatosFinanzas,
  ): Promise<MetaVista> {
    if (!esPeriodo(periodo)) {
      throw new NotFoundException('El período no existe');
    }
    exigirValidos([validarMonto(datos.monto)]);
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(MetaFinanciera)
      .values({ negocioId, periodo, monto: (datos.monto as number).toFixed(2) })
      .orUpdate(['monto', 'actualizada_en'], ['negocio_id', 'periodo'])
      .execute();
    const meta = await this.dataSource
      .getRepository(MetaFinanciera)
      .findOneByOrFail({ negocioId, periodo });
    return { periodo: meta.periodo, monto: meta.monto };
  }

  async eliminarMeta(negocioId: string, periodo: string): Promise<void> {
    if (!esPeriodo(periodo)) {
      throw new NotFoundException('El período no existe');
    }
    await this.dataSource
      .getRepository(MetaFinanciera)
      .delete({ negocioId, periodo });
  }

  /** Del negocio (RNF-7, CP-S4-55) y cargado a mano. */
  private async manual(
    negocioId: string,
    movimientoId: string,
  ): Promise<MovimientoFinanciero> {
    const movimiento = await this.dataSource
      .getRepository(MovimientoFinanciero)
      .findOneBy({ id: movimientoId, negocioId });
    if (!movimiento) {
      throw NO_EXISTE();
    }
    if (movimiento.origen !== OrigenMovimiento.MANUAL) {
      throw new ConflictException(
        'Los movimientos de pagos y devoluciones de turnos se registran solos y no se pueden modificar.',
      );
    }
    return movimiento;
  }
}
