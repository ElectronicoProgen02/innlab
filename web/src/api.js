// Llamadas a la API. El PIN se guarda en la pestaña (sessionStorage) tras pedirlo una vez.

const CLAVE_PIN = 'innlab-pin'

export function pinGuardado() {
  try { return sessionStorage.getItem(CLAVE_PIN) } catch { return null }
}
export function guardarPin(pin) {
  try { sessionStorage.setItem(CLAVE_PIN, pin) } catch { /* sin almacenamiento */ }
}
export function olvidarPin() {
  try { sessionStorage.removeItem(CLAVE_PIN) } catch { /* sin almacenamiento */ }
}

export class ErrorApi extends Error {
  constructor(mensaje, estado) { super(mensaje); this.estado = estado }
}

function mensajeDeError(cuerpo, estado) {
  const d = cuerpo && cuerpo.detail
  if (typeof d === 'string') return d
  if (Array.isArray(d) && d.length) {
    // Errores de validación de FastAPI: tomar el texto legible
    return d.map((e) => (e.msg || '').replace(/^Value error, /, '')).join('. ')
  }
  if (estado === 403) return 'PIN incorrecto'
  return `Error del servidor (${estado})`
}

export async function api(ruta, { metodo = 'GET', cuerpo, pin } = {}) {
  const headers = {}
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json'
  if (pin) headers['X-Pin'] = pin
  let resp
  try {
    resp = await fetch(ruta, { method: metodo, headers, body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined })
  } catch {
    throw new ErrorApi('No hay conexión con el servidor', 0)
  }
  const texto = await resp.text()
  let datos = null
  try { datos = texto ? JSON.parse(texto) : null } catch { datos = null }
  if (!resp.ok) {
    if (resp.status === 403) olvidarPin()
    throw new ErrorApi(mensajeDeError(datos, resp.status), resp.status)
  }
  return datos
}

export const urlCsv = (id, desde, hasta) => {
  const q = new URLSearchParams()
  if (desde) q.set('desde', desde)
  if (hasta) q.set('hasta', hasta)
  const s = q.toString()
  return `/api/registros/${id}/csv${s ? '?' + s : ''}`
}
