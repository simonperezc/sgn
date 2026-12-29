import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
} from 'typeorm';
import { Turno } from '../../../nucleo/entities/turno.entity';
import { Tratamiento } from './tratamiento.entity';

/**
 * Turno vinculado a un tratamiento (RF-59). Es una tabla del módulo, y no una
 * columna del turno, para que el núcleo no dependa de odontología (RNF-25).
 * La clave es el turno: no puede estar en dos tratamientos (CU 14, 4a).
 */
@Entity('sesion_tratamiento')
@Index('idx_sesion_tratamiento', ['tratamientoId'])
export class SesionTratamiento {
  @PrimaryColumn({ name: 'turno_id', type: 'uuid' })
  turnoId: string;

  @OneToOne(() => Turno, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'turno_id' })
  turno: Turno;

  @Column({ name: 'tratamiento_id', type: 'uuid' })
  tratamientoId: string;

  @ManyToOne(() => Tratamiento, (tratamiento) => tratamiento.sesiones, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'tratamiento_id' })
  tratamiento: Tratamiento;
}
