// Formatos en español de Colombia (coma decimal)

const cache = {}
function nf(dec) {
  if (!cache[dec]) cache[dec] = new Intl.NumberFormat('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })
  return cache[dec]
}

export const num = (v, dec = 1) => (v === null || v === undefined || Number.isNaN(v) ? '—' : nf(dec).format(v))

export function duracion(seg) {
  if (seg === null || seg === undefined) return '—'
  const s = Math.max(0, Math.floor(seg))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}

export function duracionCorta(seg) {
  if (!seg && seg !== 0) return '—'
  const h = Math.floor(seg / 3600)
  const m = Math.floor((seg % 3600) / 60)
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`
  if (m) return `${m} min`
  return `${Math.floor(seg)} s`
}

export function haceCuanto(seg) {
  if (seg === null || seg === undefined) return 'nunca'
  if (seg < 60) return `hace ${seg} s`
  if (seg < 3600) return `hace ${Math.floor(seg / 60)} min`
  if (seg < 86400) return `hace ${Math.floor(seg / 3600)} h`
  return `hace ${Math.floor(seg / 86400)} d`
}

const fFecha = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
const fHora = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false })
const fHoraSeg = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

export const fecha = (iso) => (iso ? fFecha.format(new Date(iso)).replace('.', '') : '—')
export const hora = (iso) => (iso ? fHora.format(new Date(iso)) : '')
export const horaSeg = (iso) => (iso ? fHoraSeg.format(new Date(iso)) : '')

// Valor para <input type="datetime-local"> en hora local
export function aInputLocal(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
// De datetime-local (hora local) a ISO con zona, para la API
export const deInputLocal = (v) => (v ? new Date(v).toISOString() : '')

// Un color fijo por registro, fácil de distinguir (también en claridad)
const PALETA = ['#2563EB', '#EA580C', '#0F766E', '#9333EA', '#BE185D', '#A16207', '#0369A1', '#4D7C0F']
export const colorRegistro = (id) => PALETA[(id - 1) % PALETA.length]

export const VARIABLES = [
  { clave: 'presion', nombre: 'Presión', unidad: 'psi', dec: 1 },
  { clave: 'voltaje', nombre: 'Voltaje', unidad: 'V', dec: 2 },
  { clave: 'corriente', nombre: 'Corriente', unidad: 'A', dec: 2 },
  { clave: 'potencia', nombre: 'Potencia', unidad: 'W', dec: 1 },
]
