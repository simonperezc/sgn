import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Negocio } from './negocio.entity';

/**
 * Estado de la conversación de un chat con el bot (CU 9). Un mismo chat
 * habla con el negocio cuyo enlace abrió por última vez. `datos` guarda lo
 * elegido en la reserva en curso y se vacía al terminar o cancelar.
 */
@Entity('conversacion_bot')
export class ConversacionBot {
  /** Canal de mensajería (hoy solo TELEGRAM; RNF-27). */
  @PrimaryColumn({ type: 'varchar', length: 20 })
  canal: string;

  @PrimaryColumn({ name: 'chat_id', type: 'varchar', length: 64 })
  chatId: string;

  @Column({ name: 'negocio_id', type: 'uuid', nullable: true })
  negocioId: string | null;

  @ManyToOne(() => Negocio, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio | null;

  @Column({ type: 'varchar', length: 30, default: 'INICIO' })
  paso: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  datos: Record<string, string>;

  /** Última actualización procesada: las repetidas se ignoran (CP-S5-46). */
  @Column({ name: 'ultima_actualizacion', type: 'bigint', nullable: true })
  ultimaActualizacion: string | null;

  @UpdateDateColumn({ name: 'actualizada_en', type: 'timestamptz' })
  actualizadaEn: Date;
}
