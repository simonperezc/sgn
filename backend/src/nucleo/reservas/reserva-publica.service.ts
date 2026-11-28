import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  ahoraEnUruguay,
  aMinutos,
  diaDeLaSemana,
} from '../agenda/disponibilidad';
import { horariosLibres } from '../agenda/horarios-libres';
import { turnosQueOcupan } from '../agenda/vigencia';
import { Negocio } from '../entities/negocio.entity';
import { NegocioFoto } from '../entities/negocio-foto.entity';
import { Servicio } from '../entities/servicio.entity';
import { Turno } from '../entities/turno.entity';
import type { HorarioDisponible } from '../negocios/negocio.validacion';
import { validarFecha } from '../turnos/turno.validacion';

/** Se puede reservar desde hoy hasta 60 días hacia adelante. */
export const HORIZONTE_DIAS = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que ve un visitante sin cuenta: solo datos públicos del negocio (RF-27, RF-28). */
export interface NegocioPublico {
  id: string;
  nombre: string;
  direccion: string | null;
  contacto: string | null;
  tieneFoto: boolean;
  servicios: {
    id: string;
    nombre: string;
    duracionMin: number;
    precio: string | null;
  }[];
  /** Se habilita con la integración de Mercado Pago (CU 8). */
  pagoEnLinea: boolean;
}

export interface DisponibilidadPublica {
  fecha: string;
  /** Falso si el negocio no atiende ese día de la semana (CP-S4-08). */
  atiende: boolean;
  horarios: string[];
}

/** Suma días a una fecha "AAAA-MM-DD" sin depender de la zona horaria. */
export function sumarDias(fecha: string, dias: number): string {
  const fechaUtc = new Date(`${fecha}T00:00:00Z`);
  fechaUtc.setUTCDate(fechaUtc.getUTCDate() + dias);
  return fechaUtc.toISOString().slice(0, 10);
}

function fechaInvalida(mensaje: string): BadRequestException {
  return new BadRequestException({
    message: mensaje,
    campos: [{ campo: 'fecha', mensaje }],
  });
}

/** Formulario público de reserva (CU 7): consulta sin sesión. */
@Injectable()
export class ReservaPublicaService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async negocio(negocioId: string): Promise<NegocioPublico> {
    const negocio = await this.negocioActivo(negocioId);
    const [servicios, tieneFoto] = await Promise.all([
      this.dataSource.getRepository(Servicio).find({
        where: { negocioId: negocio.id, activo: true },
        order: { nombre: 'ASC' },
      }),
      this.dataSource
        .getRepository(NegocioFoto)
        .existsBy({ negocioId: negocio.id }),
    ]);
    return {
      id: negocio.id,
      nombre: negocio.nombre,
      direccion: negocio.direccion,
      contacto: negocio.contacto,
      tieneFoto,
      servicios: servicios.map((servicio) => ({
        id: servicio.id,
        nombre: servicio.nombre,
        duracionMin: servicio.duracionMin,
        precio: servicio.precio,
      })),
      pagoEnLinea: false,
    };
  }

  async foto(negocioId: string): Promise<NegocioFoto> {
    const negocio = await this.negocioActivo(negocioId);
    const foto = await this.dataSource
      .getRepository(NegocioFoto)
      .findOneBy({ negocioId: negocio.id });
    if (!foto) {
      throw new NotFoundException('El negocio no tiene foto');
    }
    return foto;
  }

  /** Horarios libres de un servicio en una fecha (RF-29, CU 7 paso 3). */
  async disponibilidad(
    negocioId: string,
    servicioId: unknown,
    fecha: unknown,
  ): Promise<DisponibilidadPublica> {
    const negocio = await this.negocioActivo(negocioId);
    if (validarFecha(fecha)) {
      throw fechaInvalida('Elegí una fecha válida');
    }
    const dia = fecha as string;
    const ahora = ahoraEnUruguay();
    if (dia < ahora.fecha || dia > sumarDias(ahora.fecha, HORIZONTE_DIAS)) {
      throw fechaInvalida(
        `Elegí una fecha entre hoy y los próximos ${HORIZONTE_DIAS} días`,
      );
    }
    const servicio =
      typeof servicioId === 'string' && UUID.test(servicioId)
        ? await this.dataSource.getRepository(Servicio).findOneBy({
            id: servicioId,
            negocioId: negocio.id,
            activo: true,
          })
        : null;
    if (!servicio) {
      throw new NotFoundException('El servicio elegido no existe');
    }

    const horario = (negocio.horarioDisponible ?? {}) as HorarioDisponible;
    const atiende = (horario[diaDeLaSemana(dia)] ?? []).length > 0;
    if (!atiende) {
      return { fecha: dia, atiende, horarios: [] };
    }
    const ocupados = await this.dataSource
      .getRepository(Turno)
      .findBy(turnosQueOcupan({ negocioId: negocio.id, fecha: dia }));
    return {
      fecha: dia,
      atiende,
      horarios: horariosLibres(
        horario,
        dia,
        servicio.duracionMin,
        ocupados.map((turno) => ({
          id: turno.id,
          inicio: aMinutos(turno.horaInicio),
          fin: aMinutos(turno.horaFin),
        })),
        dia === ahora.fecha ? aMinutos(ahora.hora) + 1 : 0,
      ),
    };
  }

  /** CP-S4-02: un enlace inexistente o mal formado responde lo mismo. */
  private async negocioActivo(negocioId: string): Promise<Negocio> {
    const negocio = UUID.test(negocioId)
      ? await this.dataSource
          .getRepository(Negocio)
          .findOneBy({ id: negocioId, activo: true })
      : null;
    if (!negocio) {
      throw new NotFoundException('No encontramos el negocio');
    }
    return negocio;
  }
}
