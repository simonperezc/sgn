/** Por ejemplo, "30 min" o "1 h 30 min". */
export function duracion(minutos: number): string {
  const horas = Math.floor(minutos / 60)
  const resto = minutos % 60
  if (horas === 0) return `${resto} min`
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`
}

/** Por ejemplo, "$ 1.500" o "$ 2.800,50" (pesos uruguayos). */
export function precio(valor: string | null): string | null {
  if (valor === null) return null
  const numero = Number(valor)
  // Sin centavos si el precio es entero; si los tiene, siempre dos ("$ 2.800,50").
  const decimales = Number.isInteger(numero) ? 0 : 2
  return new Intl.NumberFormat('es-UY', {
    style: 'currency',
    currency: 'UYU',
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(numero)
}
