import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Cliente } from '../../../nucleo/entities/cliente.entity';
import { Presupuesto } from './presupuesto.entity';
import { SesionTratamiento } from './sesion-tratamiento.entity';

/** Tratamiento de varias sesiones de un paciente (CU 14, RF-58). */
@Entity('tratamiento')
@Check('chk_tratamiento_sesiones', `"sesiones_planificadas" >= 1`)
@Index('idx_tratamiento_cliente', ['clienteId'])
export class Tratamiento {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId: string;

  @ManyToOne(() => Cliente, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cliente_id' })
  cliente: Cliente;

  @Column({ length: 100 })
  nombre: string;

  @Column({ name: 'sesiones_planificadas', type: 'integer' })
  sesionesPlanificadas: number;

  /** Abandonado por el paciente o el profesional; se puede retomar. */
  @Column({ default: false })
  cancelado: boolean;

  @OneToMany(() => SesionTratamiento, (sesion) => sesion.tratamiento)
  sesiones: SesionTratamiento[];

  /** Nulo si todavía no se presupuestó (CU 15). */
  @OneToOne(() => Presupuesto, (presupuesto) => presupuesto.tratamiento)
  presupuesto: Presupuesto | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
