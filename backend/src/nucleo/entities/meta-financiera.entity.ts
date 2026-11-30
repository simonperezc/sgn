import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { PeriodoMeta } from './enums';
import { Negocio } from './negocio.entity';

/**
 * Meta de ingresos del negocio (CU 12, RF-47): una por tipo de período. Rige
 * para el período en curso de su tipo; el progreso se calcula con los ingresos
 * de ese período (RF-48).
 */
@Entity('meta_financiera')
@Unique('uq_meta_negocio_periodo', ['negocioId', 'periodo'])
@Check('chk_meta_monto', `"monto" > 0`)
export class MetaFinanciera {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'negocio_id', type: 'uuid' })
  negocioId: string;

  @ManyToOne(() => Negocio, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio;

  @Column({ type: 'enum', enum: PeriodoMeta, enumName: 'periodo_meta' })
  periodo: PeriodoMeta;

  /** TypeORM lo devuelve como string. */
  @Column({ type: 'numeric', precision: 12, scale: 2 })
  monto: string;

  @UpdateDateColumn({ name: 'actualizada_en', type: 'timestamptz' })
  actualizadaEn: Date;
}
