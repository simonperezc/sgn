import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { textoCifrado } from '../../config/cifrado';
import { Canal, EstadoTurno, ResultadoTurno } from './enums';
import { Negocio } from './negocio.entity';
import { Cliente } from './cliente.entity';
import { Profesional } from './profesional.entity';
import { Servicio } from './servicio.entity';

@Entity('turno')
export class Turno {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'date' })
  fecha: string;

  @Column({ name: 'hora_inicio', type: 'time' })
  horaInicio: string;

  @Column({ name: 'hora_fin', type: 'time' })
  horaFin: string;

  @Column({ type: 'enum', enum: EstadoTurno, enumName: 'estado_turno' })
  estado: EstadoTurno;

  @Column({ type: 'enum', enum: Canal, enumName: 'canal' })
  canal: Canal;

  /** Cifrada en la base (RNF-32). */
  @Column({
    name: 'nota_cliente',
    type: 'text',
    nullable: true,
    transformer: textoCifrado,
  })
  notaCliente: string | null;

  @Column({
    type: 'enum',
    enum: ResultadoTurno,
    enumName: 'resultado_turno',
    nullable: true,
  })
  resultado: ResultadoTurno | null;

  /** Cifrada en la base (RNF-32). */
  @Column({
    name: 'nota_cierre',
    type: 'text',
    nullable: true,
    transformer: textoCifrado,
  })
  notaCierre: string | null;

  @Column({ name: 'fecha_cierre', type: 'timestamptz', nullable: true })
  fechaCierre: Date | null;

  /**
   * Reserva pendiente de pago en línea: ocupa el horario hasta este momento.
   * Vencida, el horario vuelve a estar disponible (sin tarea programada).
   */
  @Column({ name: 'retenido_hasta', type: 'timestamptz', nullable: true })
  retenidoHasta: Date | null;

  /** Nombre que escribió el cliente al reservar; no modifica su ficha (RNF-33). */
  @Column({
    name: 'nombre_informado',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  nombreInformado: string | null;

  @Column({ name: 'negocio_id', type: 'uuid' })
  negocioId: string;

  @ManyToOne(() => Negocio, (negocio) => negocio.turnos, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'negocio_id' })
  negocio: Negocio;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId: string;

  @ManyToOne(() => Cliente, (cliente) => cliente.turnos, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'cliente_id' })
  cliente: Cliente;

  @Column({ name: 'servicio_id', type: 'uuid' })
  servicioId: string;

  @ManyToOne(() => Servicio, (servicio) => servicio.turnos, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'servicio_id' })
  servicio: Servicio;

  /** Quién lo atiende (RF-102). */
  @Column({ name: 'profesional_id', type: 'uuid' })
  profesionalId: string;

  @ManyToOne(() => Profesional, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'profesional_id' })
  profesional: Profesional;

  /**
   * El negocio cambió la fecha, la hora, el servicio o el profesional: el cliente puede
   * cancelarlo por el bot sin el límite de 23 horas, hasta el inicio.
   */
  @Column({ name: 'cambiado_por_negocio', default: false })
  cambiadoPorNegocio: boolean;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
