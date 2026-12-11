import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, guardarPin, pinGuardado } from '../api'
import { Alerta, Candado, Check } from './Iconos'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

const CADA_MS = 3000

export function ProveedorApp({ children }) {
  // ---- Estado en vivo compartido: una sola consulta a /api/estado para toda la app
  const [estado, setEstado] = useState(null)
  const [sinConexion, setSinConexion] = useState(false)
  const timer = useRef(null)

  const refrescar = useCallback(async () => {
    try {
      const e = await api('/api/estado?minutos_grafica=60')
      setEstado(e)
      setSinConexion(false)
    } catch {
      setSinConexion(true)
    }
  }, [])

  useEffect(() => {
    let vivo = true
    const ciclo = async () => {
      if (!vivo) return
      if (document.visibilityState === 'visible') await refrescar()
      timer.current = setTimeout(ciclo, CADA_MS)
    }
    ciclo()
    return () => { vivo = false; clearTimeout(timer.current) }
  }, [refrescar])

  // ---- Avisos flotantes
  const [avisos, setAvisos] = useState([])
  const avisar = useCallback((texto, tipo = 'ok') => {
    const id = Math.random()
    setAvisos((a) => [...a, { id, texto, tipo }])
    setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), 4500)
  }, [])

  // ---- PIN: se pide una vez por pestaña
  const [pidiendo, setPidiendo] = useState(null) // { resolver, motivo }
  const pedirPin = useCallback((motivo) => {
    const guardado = pinGuardado()
    if (guardado) return Promise.resolve(guardado)
    return new Promise((resolver) => setPidiendo({ resolver, motivo }))
  }, [])

  return (
    <Ctx.Provider value={{ estado, sinConexion, refrescar, avisar, pedirPin }}>
      {children}
      {pidiendo && (
        <VentanaPin
          motivo={pidiendo.motivo}
          alTerminar={(pin) => { pidiendo.resolver(pin); setPidiendo(null) }}
        />
      )}
      <div className="avisos-flotantes" role="status" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso ${a.tipo}`}>
            {a.tipo === 'ok' ? <Check /> : <Alerta />}
            {a.texto}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

function VentanaPin({ motivo, alTerminar }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function confirmar(e) {
    e.preventDefault()
    setEnviando(true)
    try {
      await api('/api/pin', { metodo: 'POST', cuerpo: { pin } })
      guardarPin(pin)
      alTerminar(pin)
    } catch (err) {
      setError(err.message)
      setEnviando(false)
    }
  }

  return (
    <div className="velo" role="dialog" aria-modal="true" aria-labelledby="titulo-pin">
      <form className="modal" onSubmit={confirmar}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Candado width={20} height={20} />
          <h2 id="titulo-pin">Escribe el PIN</h2>
        </div>
        <p className="sutil" style={{ fontSize: 14 }}>{motivo || 'Esta acción requiere el PIN del laboratorio.'}</p>
        <label className="campo">PIN
          <input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => { setPin(e.target.value); setError('') }} />
        </label>
        {error && <div className="aviso error"><Alerta />{error}</div>}
        <div className="botones">
          <button type="button" className="boton" onClick={() => alTerminar(null)}>Cancelar</button>
          <button type="submit" className="boton primario" disabled={!pin || enviando}>Continuar</button>
        </div>
      </form>
    </div>
  )
}
