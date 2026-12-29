import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Negocio } from './negocio.entity';

/** Período en que el negocio no atiende, por días completos (RF-106). */
@Entity('cierre_negocio')
export class CierreNegocio {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'negocio_id', type: 'uuid' })
  negocioId: string;

  @ManyToOne(() => Negocio, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio;

  /** Primer y último día, incluidos. */
  @Column({ type: 'date' })
  desde: string;

  @Column({ type: 'date' })
  hasta: string;

  /** Para el dueño, por ejemplo "Vacaciones"; no se muestra a los clientes. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  descripcion: string | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
