/** Tipo de antecedente clínico (RF-57). */
export enum TipoAntecedente {
  ALERGIA = 'ALERGIA',
  CONDICION_PREEXISTENTE = 'CONDICION_PREEXISTENTE',
}

/**
 * Estado de un tratamiento. Se calcula (RF-60): solo la cancelación se guarda,
 * así el núcleo no necesita conocer el módulo al cerrar un turno (RNF-25).
 */
export enum EstadoTratamiento {
  EN_CURSO = 'EN_CURSO',
  FINALIZADO = 'FINALIZADO',
  CANCELADO = 'CANCELADO',
}
