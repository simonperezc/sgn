import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  EstadoMensajeTurno,
  EstadoPago,
  TipoMensajeTurno,
} from '../../entities/enums';
import { MensajeTurno } from '../../entities/mensaje-turno.entity';
import { Pago } from '../../entities/pago.entity';
import { Turno } from '../../entities/turno.entity';
import {
  conProfesional,
  nombreSiHayVarios,
} from '../../agenda/agenda-profesionales';
import { TurnoService, type EventoTurno } from '../../turnos/turno.service';
import { fechaLarga } from '../bot/bot-formato';
import {
  CANAL_MENSAJERIA,
  type CanalMensajeria,
  type MensajeSaliente,
} from '../canal-mensajeria';

const TIPO: Record<EventoTurno['tipo'], TipoMensajeTurno> = {
  CREADO: TipoMensajeTurno.CONFIRMACION,
  MODIFICADO: TipoMensajeTurno.CAMBIO,
  CANCELADO: TipoMensajeTurno.CANCELACION,
};

/** Inicio del turno como instante (Uruguay, UTC−3 todo el año desde 2015). */
export function inicioDelTurno(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora.slice(0, 5)}:00-03:00`);
}

/**
 * Avisos al cliente de lo que hace el negocio con sus turnos (RF-98): alta,
 * cambio de fecha, hora o servicio, y cancelación. Telegram solo permite
 * escribirle a quien ya habló con el bot: sin chat vinculado, el aviso queda
 * registrado como SIN_CANAL y la agenda lo muestra (CP-S5-72).
 */
@Injectable()
export class AvisosClienteService implements OnModuleInit {
  private readonly logger = new Logger(AvisosClienteService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(CANAL_MENSAJERIA) private readonly canal: CanalMensajeria,
    private readonly turnos: TurnoService,
  ) {}

  onModuleInit(): void {
    this.turnos.alCambiarTurno((evento) => this.avisar(evento));
  }

  async avisar(evento: EventoTurno): Promise<void> {
    const turno = await this.dataSource.getRepository(Turno).findOne({
      where: { id: evento.turnoId },
      relations: {
        cliente: true,
        servicio: true,
        negocio: true,
        profesional: true,
      },
    });
    if (!turno) return;
    const tipo = TIPO[evento.tipo];
    const chat = turno.cliente.telegramChatId;
    const registro = {
      turnoId: turno.id,
      tipo,
      inicioTurno: inicioDelTurno(turno.fecha, turno.horaInicio),
    };
    const tomado = await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(MensajeTurno)
      .values({
        ...registro,
        estado: chat
          ? EstadoMensajeTurno.PENDIENTE
          : EstadoMensajeTurno.SIN_CANAL,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    if (!chat || (tomado.raw as unknown[]).length === 0) {
      return;
    }
    let estado = EstadoMensajeTurno.ENVIADO;
    try {
      await this.canal.enviar(chat, await this.mensaje(turno, tipo));
    } catch (error) {
      // CP-S5-77: sin detalles técnicos; el turno ya quedó guardado.
      this.logger.error(
        `No se pudo enviar un aviso por ${this.canal.nombre}: ${(error as Error).message}`,
      );
      estado = EstadoMensajeTurno.FALLIDO;
    }
    await this.dataSource
      .getRepository(MensajeTurno)
      .update(registro, { estado });
  }

  private async mensaje(
    turno: Turno,
    tipo: TipoMensajeTurno,
  ): Promise<MensajeSaliente> {
    const quien = conProfesional(
      await nombreSiHayVarios(
        this.dataSource.manager,
        turno.negocioId,
        turno.profesional,
      ),
    );
    const detalle = `${turno.servicio.nombre}${quien} el ${fechaLarga(turno.fecha)} a las ${turno.horaInicio.slice(0, 5)}`;
    const negocio = turno.negocio.nombre;
    if (tipo === TipoMensajeTurno.CONFIRMACION) {
      return {
        texto: `${negocio} te agendó un turno: ${detalle}. Te vamos a mandar un recordatorio antes.`,
      };
    }
    if (tipo === TipoMensajeTurno.CAMBIO) {
      // Decisión del sprint: se puede cancelar hasta el inicio, sin el límite de 23 horas.
      return {
        texto: `${negocio} cambió tu turno. Ahora es: ${detalle}. Si no te queda bien, podés cancelarlo.`,
        botones: [[{ texto: 'Cancelar turno', dato: `rc:${turno.id}` }]],
      };
    }
    const pago = await this.dataSource
      .getRepository(Pago)
      .findOneBy({ turnoId: turno.id });
    const devolucion =
      pago?.estado === EstadoPago.APROBADO
        ? ' Como ya lo pagaste, el negocio se va a comunicar con vos para devolverte el dinero.'
        : '';
    return {
      texto: `${negocio} canceló tu turno de ${detalle}.${devolucion}`,
    };
  }
}
