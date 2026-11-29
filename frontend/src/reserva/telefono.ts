/**
 * Misma regla que el backend (RF-89): teléfono uruguayo, celular (09X XXX XXX)
 * o fijo de 8 dígitos (2… o 4…), con o sin +598. Se valida acá para avisar
 * antes de enviar (CP-S4-14); el backend lo vuelve a validar.
 */
export function telefonoValido(valor: string): boolean {
  const limpio = valor.replace(/[\s\-().]/g, '')
  let nacional: string
  if (/^\+598\d+$/.test(limpio)) nacional = limpio.slice(4)
  else if (/^00598\d+$/.test(limpio)) nacional = limpio.slice(5)
  else if (/^598\d{8}$/.test(limpio)) nacional = limpio.slice(3)
  else if (/^0\d+$/.test(limpio)) nacional = limpio.slice(1)
  else if (/^\d+$/.test(limpio)) nacional = limpio
  else return false
  return /^(9|2|4)\d{7}$/.test(nacional)
}

export const MENSAJE_TELEFONO_INVALIDO =
  'Ingresá un teléfono uruguayo válido: celular (09X XXX XXX) o fijo de 8 dígitos'
