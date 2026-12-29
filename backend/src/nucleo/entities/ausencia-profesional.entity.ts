import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Profesional } from './profesional.entity';

/**
 * Ausencia de un profesional (RF-106): días completos o una franja de un solo
 * día. No guarda el motivo, que podría ser un dato de salud.
 */
@Entity('ausencia_profesional')
export class AusenciaProfesional {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'profesional_id', type: 'uuid' })
  profesionalId: string;

  @ManyToOne(() => Profesional, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'profesional_id' })
  profesional: Profesional;

  /** Primer y último día, incluidos. */
  @Column({ type: 'date' })
  desde: string;

  @Column({ type: 'date' })
  hasta: string;

  /** Con horas, es una franja de un único día; nulas, días completos. */
  @Column({ name: 'hora_inicio', type: 'time', nullable: true })
  horaInicio: string | null;

  @Column({ name: 'hora_fin', type: 'time', nullable: true })
  horaFin: string | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
