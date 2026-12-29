/** Rol global en la plataforma. Dueño y empleado se definen por negocio, no acá. */
export enum Rol {
  USUARIO = 'USUARIO',
  ADMIN_PLATAFORMA = 'ADMIN_PLATAFORMA',
}

/** Plantilla elegida al registrar el negocio; no se puede cambiar después (RF-22). */
export enum Plantilla {
  GENERICO = 'GENERICO',
  ODONTOLOGIA = 'ODONTOLOGIA',
  NUTRICION = 'NUTRICION',
}

/** Qué horario usa un servicio (RF-103). */
export enum TipoHorario {
  /** El del negocio. */
  NEGOCIO = 'NEGOCIO',
  /** Días y franjas propios, que reemplazan a los del negocio. */
  SEMANAL = 'SEMANAL',
  /** Solo en fechas puntuales, con sus franjas. */
  FECHAS = 'FECHAS',
}

export enum EstadoTurno {
  PENDIENTE_PAGO = 'PENDIENTE_PAGO',
  CONFIRMADO = 'CONFIRMADO',
  CANCELADO = 'CANCELADO',
}

export enum Canal {
  MANUAL = 'MANUAL',
  WEB = 'WEB',
  TELEGRAM = 'TELEGRAM',
}

/** Resultado del cierre de turno (RF-86). Nulo mientras el turno no se cerró. */
export enum ResultadoTurno {
  REALIZADO = 'REALIZADO',
  NO_ASISTIO = 'NO_ASISTIO',
}

/** Forma de pago elegida en la reserva (RF-37, RF-39). */
export enum MetodoPago {
  MERCADO_PAGO = 'MERCADO_PAGO',
  EFECTIVO = 'EFECTIVO',
}

/** Estado del pago de un turno (RF-40). */
export enum EstadoPago {
  PENDIENTE = 'PENDIENTE',
  APROBADO = 'APROBADO',
  RECHAZADO = 'RECHAZADO',
  /** RF-100: el negocio devolvió el pago de un turno cancelado. */
  DEVUELTO = 'DEVUELTO',
}

/** Tipo de movimiento financiero del negocio (RF-45, RF-46). */
export enum TipoMovimiento {
  INGRESO = 'INGRESO',
  GASTO = 'GASTO',
}

/** De dónde viene un movimiento: carga manual o un pago aprobado (RF-41). */
export enum OrigenMovimiento {
  MANUAL = 'MANUAL',
  PAGO_TURNO = 'PAGO_TURNO',
  /** RF-100: gasto por la devolución del pago de un turno cancelado. */
  DEVOLUCION = 'DEVOLUCION',
  /** Pago parcial de un presupuesto, registrado por un módulo de rubro. */
  PAGO_PRESUPUESTO = 'PAGO_PRESUPUESTO',
  /** Gasto que compensa un pago de presupuesto cargado por error. */
  ANULACION_PAGO = 'ANULACION_PAGO',
}

/** Período de una meta financiera y de las consultas de finanzas (RF-47). */
export enum PeriodoMeta {
  SEMANAL = 'SEMANAL',
  MENSUAL = 'MENSUAL',
  ANUAL = 'ANUAL',
}

/** Mensajes al cliente sobre un turno (RF-33, RF-34; avisos del negocio). */
export enum TipoMensajeTurno {
  RECORDATORIO_24H = 'RECORDATORIO_24H',
  RECORDATORIO_2H = 'RECORDATORIO_2H',
  CONFIRMACION = 'CONFIRMACION',
  CAMBIO = 'CAMBIO',
  CANCELACION = 'CANCELACION',
}

/** PENDIENTE: tomado para enviar; SIN_CANAL: el cliente no tiene Telegram vinculado. */
export enum EstadoMensajeTurno {
  PENDIENTE = 'PENDIENTE',
  ENVIADO = 'ENVIADO',
  FALLIDO = 'FALLIDO',
  SIN_CANAL = 'SIN_CANAL',
}

/** Avisos al negocio (RF-36). */
export enum TipoNotificacion {
  CANCELACION_CLIENTE = 'CANCELACION_CLIENTE',
}
