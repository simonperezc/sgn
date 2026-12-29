import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  EstadoMensajeTurno,
  EstadoTurno,
  TipoMensajeTurno,
} from '../../entities/enums';
import { conProfesional } from '../../agenda/agenda-profesionales';
import { MensajeTurno } from '../../entities/mensaje-turno.entity';
import { fechaLarga, HORAS_LIMITE_CANCELACION } from '../bot/bot-formato';
import {
  CANAL_MENSAJERIA,
  type CanalMensajeria,
  type MensajeSaliente,
} from '../canal-mensajeria';
import {
  ANTICIPACION_MIN,
  restarMinutos,
  TOLERANCIA_MIN,
  type TipoRecordatorio,
} from './programacion';

/** Un turno al que le toca un recordatorio en esta ejecución. */
interface Pendiente {
  id: string;
  fecha: string;
  hora: string;
  inicio: Date;
  chat: string;
  servicio: string;
  negocio: string;
  contacto: string | null;
  /** Quién lo atiende, si en el negocio atiende más de una persona. */
  profesional: string | null;
}

export interface ResumenEjecucion {
  enviados: number;
  fallidos: number;
}

/** Inicio del turno como instante, con la hora de Uruguay. */
const INICIO = `((t.fecha + t.hora_inicio) AT TIME ZONE 'America/Montevideo')`;

/**
 * Recordatorios de 24 y 2 horas (CU 10, RF-33, RF-34). No se programan: en
 * cada ejecución se buscan los turnos cuyo momento de aviso ya llegó (dentro
 * de una tolerancia) y todavía no tienen el mensaje registrado. Solo turnos
 * confirmados de clientes con Telegram vinculado.
 */
@Injectable()
export class RecordatoriosService {
  private readonly logger = new Logger(RecordatoriosService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(CANAL_MENSAJERIA) private readonly canal: CanalMensajeria,
  ) {}

  async ejecutar(ahora = new Date()): Promise<ResumenEjecucion> {
    const resumen: ResumenEjecucion = { enviados: 0, fallidos: 0 };
    for (const tipo of Object.keys(ANTICIPACION_MIN) as TipoRecordatorio[]) {
      for (const turno of await this.pendientes(tipo, ahora)) {
        if (!(await this.tomar(turno, tipo))) {
          continue; // Otra ejecución ya lo tomó (CP-S5-55).
        }
        const enviado = await this.enviar(turno, tipo);
        await this.dataSource.getRepository(MensajeTurno).update(
          { turnoId: turno.id, tipo, inicioTurno: turno.inicio },
          {
            estado: enviado
              ? EstadoMensajeTurno.ENVIADO
              : EstadoMensajeTurno.FALLIDO,
          },
        );
        resumen[enviado ? 'enviados' : 'fallidos']++;
      }
    }
    return resumen;
  }

  /**
   * Turnos con el momento del recordatorio entre (ahora − tolerancia) y
   * ahora, posterior a la reserva (CP-S5-52, 53) y sin mensaje registrado
   * para el inicio actual del turno (CP-S5-55, 57).
   */
  private pendientes(
    tipo: TipoRecordatorio,
    ahora: Date,
  ): Promise<Pendiente[]> {
    const momento = `(${INICIO} - make_interval(mins => $2))`;
    return this.dataSource.query<Pendiente[]>(
      `SELECT t.id, to_char(t.fecha, 'YYYY-MM-DD') AS fecha,
              to_char(t.hora_inicio, 'HH24:MI') AS hora,
              ${INICIO} AS inicio, c.telegram_chat_id AS chat,
              s.nombre AS servicio, n.nombre AS negocio, n.contacto,
              CASE WHEN (SELECT count(*) FROM profesional otros
                          WHERE otros.negocio_id = t.negocio_id AND otros.atiende) > 1
                   THEN p.nombre_visible END AS profesional
         FROM turno t
         JOIN cliente c ON c.id = t.cliente_id
         JOIN servicio s ON s.id = t.servicio_id
         JOIN profesional p ON p.id = t.profesional_id
         JOIN negocio n ON n.id = t.negocio_id
        WHERE t.estado = $4
          AND t.resultado IS NULL
          AND c.telegram_chat_id IS NOT NULL
          AND ${momento} <= $1
          AND ${momento} > $1 - make_interval(mins => $3)
          AND ${momento} > t.creado_en
          AND NOT EXISTS (
            SELECT 1 FROM mensaje_turno m
             WHERE m.turno_id = t.id AND m.tipo = $5 AND m.inicio_turno = ${INICIO})
        ORDER BY ${INICIO}`,
      [
        ahora,
        ANTICIPACION_MIN[tipo],
        TOLERANCIA_MIN,
        EstadoTurno.CONFIRMADO,
        tipo,
      ],
    );
  }

  /** Registra el mensaje antes de enviarlo: si ya existía, no lo repite. */
  private async tomar(
    turno: Pendiente,
    tipo: TipoRecordatorio,
  ): Promise<boolean> {
    const resultado = await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(MensajeTurno)
      .values({
        turnoId: turno.id,
        tipo,
        inicioTurno: turno.inicio,
        estado: EstadoMensajeTurno.PENDIENTE,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    return (resultado.raw as unknown[]).length > 0;
  }

  /** CP-S5-59: si Telegram falla, se registra sin detalles técnicos. */
  private async enviar(
    turno: Pendiente,
    tipo: TipoRecordatorio,
  ): Promise<boolean> {
    try {
      await this.canal.enviar(turno.chat, this.mensaje(turno, tipo));
      return true;
    } catch (error) {
      this.logger.error(
        `No se pudo enviar un recordatorio por ${this.canal.nombre}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  private mensaje(turno: Pendiente, tipo: TipoRecordatorio): MensajeSaliente {
    const servicio = `${turno.servicio}${conProfesional(turno.profesional)}`;
    const cuando = `el ${fechaLarga(turno.fecha)} a las ${turno.hora}`;
    if (tipo === TipoMensajeTurno.RECORDATORIO_24H) {
      const limite = restarMinutos(
        { fecha: turno.fecha, hora: turno.hora },
        HORAS_LIMITE_CANCELACION * 60,
      );
      return {
        texto: `Recordatorio: tenés turno de ${servicio} en ${turno.negocio} ${cuando}. Si no podés ir, podés cancelarlo hasta las ${limite.hora} del ${fechaLarga(limite.fecha)}.`,
        botones: [[{ texto: 'Cancelar turno', dato: `rc:${turno.id}` }]],
      };
    }
    // RF-35: a 2 horas ya no se puede cancelar por el bot.
    const contacto = turno.contacto ? `: ${turno.contacto}` : '';
    return {
      texto: `Recordatorio: hoy a las ${turno.hora} tenés turno de ${servicio} en ${turno.negocio}. Si no podés ir, comunicate con el negocio${contacto}.`,
    };
  }
}
