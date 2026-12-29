import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Cliente } from '../../nucleo/entities/cliente.entity';
import { Usuario } from '../../nucleo/entities/usuario.entity';
import { EstadoConsentimiento } from './estado-consentimiento';
import { PoliticaPrivacidad } from './politica-privacidad.entity';

/**
 * Consentimiento otorgado (RF-80): versión de la política aceptada, fecha y hora
 * y estado. El de un usuario se crea antes del registro en Cognito, sin usuario,
 * y se vincula cuando se crea su perfil local. El de un cliente se guarda junto
 * con su reserva (CU 7), o lo registra el negocio si lo dio en persona (CU 14).
 * Nunca es de los dos a la vez.
 */
@Entity('consentimiento_informado')
@Check(
  'chk_consentimiento_titular',
  `"usuario_id" IS NULL OR "cliente_id" IS NULL`,
)
export class ConsentimientoInformado {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'politica_id', type: 'uuid' })
  politicaId: string;

  @ManyToOne(() => PoliticaPrivacidad, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'politica_id' })
  politica: PoliticaPrivacidad;

  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId: string | null;

  @ManyToOne(() => Usuario, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'usuario_id' })
  usuario: Usuario | null;

  @Column({ name: 'cliente_id', type: 'uuid', nullable: true })
  clienteId: string | null;

  @ManyToOne(() => Cliente, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cliente_id' })
  cliente: Cliente | null;

  /** Quién del negocio registró que el cliente lo dio; nulo si lo aceptó él mismo. */
  @Column({ name: 'registrado_por_id', type: 'uuid', nullable: true })
  registradoPorId: string | null;

  @ManyToOne(() => Usuario, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'registrado_por_id' })
  registradoPor: Usuario | null;

  @Column({
    type: 'enum',
    enum: EstadoConsentimiento,
    enumName: 'estado_consentimiento',
    default: EstadoConsentimiento.ACEPTADO,
  })
  estado: EstadoConsentimiento;

  @Column({ name: 'fecha_hora', type: 'timestamptz', default: () => 'now()' })
  fechaHora: Date;

  @Column({ name: 'fecha_revocacion', type: 'timestamptz', nullable: true })
  fechaRevocacion: Date | null;
}
