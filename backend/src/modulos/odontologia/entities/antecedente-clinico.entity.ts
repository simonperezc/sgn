import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { textoCifrado } from '../../../config/cifrado';
import { Cliente } from '../../../nucleo/entities/cliente.entity';
import { TipoAntecedente } from './enums';

/**
 * Antecedente clínico de un paciente (CU 14, RF-57). No se borra: si deja de
 * valer, se marca como no vigente. El cliente no tiene la relación inversa,
 * porque el núcleo no conoce los módulos por rubro (RNF-25).
 */
@Entity('antecedente_clinico')
@Index('idx_antecedente_cliente', ['clienteId'])
export class AntecedenteClinico {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId: string;

  @ManyToOne(() => Cliente, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cliente_id' })
  cliente: Cliente;

  @Column({ type: 'enum', enum: TipoAntecedente })
  tipo: TipoAntecedente;

  /** Dato de salud: se guarda cifrado (RNF-1, CP-S6-07). */
  @Column({ type: 'text', transformer: textoCifrado })
  descripcion: string;

  @Column({ default: true })
  vigente: boolean;

  @CreateDateColumn({ name: 'fecha_registro', type: 'timestamptz' })
  fechaRegistro: Date;
}
