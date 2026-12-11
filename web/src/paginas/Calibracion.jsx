import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import Confirmar from '../componentes/Confirmar'
import { useApp } from '../componentes/Contexto'
import { Alerta } from '../componentes/Iconos'
import { fecha, haceCuanto, num } from '../formato'

const P = ['P1', 'P2', 'P3']
const E = ['E1', 'E2', 'E3']

// Misma regresión que la API (y que el Excel): voltaje = pendiente * presión + offset
function ajustar(puntos) {
  if (puntos.length < 2) return null
  const n = puntos.length
  const mx = puntos.reduce((s, p) => s + p.p, 0) / n
  const my = puntos.reduce((s, p) => s + p.v, 0) / n
  let sxx = 0, sxy = 0, syy = 0
  for (const p of puntos) { sxx += (p.p - mx) ** 2; sxy += (p.p - mx) * (p.v - my); syy += (p.v - my) ** 2 }
  if (!sxx) return null
  const pendiente = sxy / sxx
  return { pendiente, offset: my - pendiente * mx, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 }
}

const calidad = (r2) => (r2 >= 0.999 ? ['excelente', 'ok'] : r2 >= 0.995 ? ['buena', 'ok'] : ['revisa los puntos', 'alerta'])

export default function Calibracion() {
  const { estado, avisar, pedirPin } = useApp()
  const [cals, setCals] = useState([])
  const [objetivo, setObjetivo] = useState(null) // { pcb, entrada }
  const [borrando, setBorrando] = useState(null)

  const cargarCals = () => api('/api/calibraciones').then(setCals).catch(() => {})
  useEffect(() => { cargarCals() }, [])

  const pcbs = estado?.pcbs || []
  const nombreCal = (id) => cals.find((c) => c.id === id)?.nombre || '—'

  async function borrar() {
    const pin = await pedirPin('Borrar una calibración requiere el PIN.')
    if (pin) {
      try { await api(`/api/calibraciones/${borrando.id}`, { metodo: 'DELETE', pin }); avisar('Calibración borrada'); cargarCals() } catch (e) { avisar(e.message, 'error') }
    }
    setBorrando(null)
  }

  return (
    <>
      <header className="encabezado">
        <div>
          <h1>Dispositivos y calibración</h1>
          <p>Qué sensor tiene cada entrada y con qué calibración se convierte el voltaje a presión.</p>
        </div>
      </header>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 380px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {pcbs.length === 0 && <div className="tarjeta sutil">Aún no se ha conectado ninguna PCB.</div>}
          {pcbs.map((p) => (
            <section key={p.id} className="tarjeta" aria-label={p.id} style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span className="punto" style={{ width: 9, height: 9, background: p.en_linea ? 'var(--verde)' : '#94A3B8' }} />
                <h2 style={{ fontSize: 16 }}>{p.nombre || p.id}</h2>
                <span className="sutil" style={{ fontSize: 12 }}>
                  {p.en_linea ? `En línea${p.rssi ? ` · WiFi ${p.rssi} dBm` : ''}${p.firmware ? ` · firmware ${p.firmware}` : ''}` : `Sin conexión ${haceCuanto(p.segundos_sin_datos)}`}
                </span>
              </div>
              <table className="tabla" style={{ fontSize: 13 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: '14%' }}>Entrada</th>
                    <th scope="col" style={{ width: '42%' }}>Última calibración</th>
                    <th scope="col" style={{ width: '22%' }}>Señal</th>
                    <th scope="col" style={{ width: '22%' }}><span className="oculto">Acción</span></th>
                  </tr>
                </thead>
                <tbody>
                  {P.map((ent) => {
                    const l = p.lecturas[ent]
                    const activo = objetivo?.pcb === p.id && objetivo?.entrada === ent
                    return (
                      <tr key={ent} style={activo ? { background: '#F5F8FF' } : undefined}>
                        <td><strong>{ent}</strong></td>
                        <td>{nombreCal(l?.calibracion_id)}</td>
                        <td className="num">{l?.senal_v == null ? '—' : `${num(l.senal_v, 3)} V`}</td>
                        <td>
                          {activo ? <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--azul)' }}>Calibrando…</span>
                            : <button type="button" className="boton chico" disabled={!p.en_linea || !!objetivo} onClick={() => setObjetivo({ pcb: p.id, entrada: ent })}>Calibrar</button>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="sutil" style={{ fontSize: 12, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                {E.map((ent) => {
                  const l = p.lecturas[ent]
                  return <span key={ent} className="num">{ent}: {l?.voltaje == null ? 'sin lectura' : `${num(l.voltaje, 2)} V · ${num(l.corriente, 3)} A`}</span>
                })}
              </div>
            </section>
          ))}

          <section className="tarjeta" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ fontSize: 16 }}>Calibraciones guardadas</h2>
            {cals.map((c) => (
              <div key={c.id} className="caja-gris" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', fontSize: 13, flexWrap: 'wrap' }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong>{c.nombre}</strong>
                  <span className="sutil"> · {c.predeterminada ? 'predeterminada' : `${c.puntos?.length || 0} puntos · ${fecha(c.creada).split(',')[0]}`}{c.registros ? ` · usada en ${c.registros} registro${c.registros === 1 ? '' : 's'}` : ''}</span>
                </span>
                <span className="num sutil">{c.r2 ? `R² ${num(c.r2, 4)}` : ''}</span>
                {!c.predeterminada && !c.registros && (
                  <button type="button" className="boton chico" onClick={() => setBorrando(c)} aria-label={`Borrar ${c.nombre}`}>Borrar</button>
                )}
              </div>
            ))}
          </section>
        </div>

        {objetivo ? (
          <Asistente key={`${objetivo.pcb}-${objetivo.entrada}`} objetivo={objetivo} alTerminar={() => { setObjetivo(null); cargarCals() }} />
        ) : (
          <section className="tarjeta" style={{ flex: '1.4 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2>Calibrar un sensor</h2>
            <ol className="sutil" style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.7 }}>
              <li>Conecta el sensor a una entrada de presión de una PCB en línea.</li>
              <li>Pulsa <strong>Calibrar</strong> junto a esa entrada.</li>
              <li>Ten a mano el manómetro de referencia.</li>
            </ol>
          </section>
        )}
      </div>

      {borrando && (
        <Confirmar titulo={`¿Borrar «${borrando.nombre}»?`} texto="Solo se pueden borrar calibraciones que no se han usado en ningún registro."
          boton="Borrar" peligro alCancelar={() => setBorrando(null)} alConfirmar={borrar} />
      )}
    </>
  )
}

function Asistente({ objetivo, alTerminar }) {
  const { estado, refrescar, avisar, pedirPin } = useApp()
  const [puntos, setPuntos] = useState([])
  const [presion, setPresion] = useState('')
  const [nombre, setNombre] = useState('')
  const [guardando, setGuardando] = useState(false)
  const historia = useRef([])

  const pcb = estado?.pcbs?.find((p) => p.id === objetivo.pcb)
  const senal = pcb?.lecturas[objetivo.entrada]?.senal_v ?? null

  // Pedir a la PCB que envíe cada 1 s, y refrescar más seguido mientras se calibra
  useEffect(() => {
    api(`/api/pcbs/${objetivo.pcb}/modo-calibracion`, { metodo: 'POST', cuerpo: { activo: true } }).catch(() => {})
    const t = setInterval(refrescar, 1000)
    return () => {
      clearInterval(t)
      api(`/api/pcbs/${objetivo.pcb}/modo-calibracion`, { metodo: 'POST', cuerpo: { activo: false } }).catch(() => {})
    }
  }, [objetivo.pcb, refrescar])

  // Estabilidad: últimas 5 lecturas dentro de ±5 mV
  useEffect(() => {
    if (senal !== null) historia.current = [...historia.current.slice(-4), senal]
  }, [senal, estado?.hora_servidor])
  const h = historia.current
  const estable = h.length >= 4 && Math.max(...h) - Math.min(...h) <= 0.01

  const fit = useMemo(() => ajustar(puntos), [puntos])
  const presionNum = parseFloat(String(presion).replace(',', '.'))

  function capturar(e) {
    e.preventDefault()
    if (senal === null || Number.isNaN(presionNum)) return
    setPuntos((ps) => [...ps, { v: Math.round(senal * 10000) / 10000, p: presionNum }])
    setPresion('')
  }

  async function guardar() {
    const pin = await pedirPin('Guardar una calibración requiere el PIN.')
    if (!pin) return
    setGuardando(true)
    try {
      await api('/api/calibraciones', { metodo: 'POST', pin, cuerpo: { nombre: nombre.trim(), puntos, pcb_id: objetivo.pcb, entrada: objetivo.entrada } })
      avisar(`«${nombre.trim()}» guardada y asignada a ${objetivo.entrada}`)
      alTerminar()
    } catch (e) {
      avisar(e.message, 'error')
      setGuardando(false)
    }
  }

  const [calTexto, calTipo] = fit ? calidad(fit.r2) : []
  const puedeGuardar = fit && fit.pendiente > 0 && nombre.trim() && puntos.length >= 2

  return (
    <section aria-label="Asistente de calibración" className="tarjeta" style={{ flex: '1.4 1 520px', minWidth: 0, border: '2px solid var(--azul)', padding: 21, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 18 }}>Calibrar {objetivo.pcb} · entrada {objetivo.entrada}</h2>
        <span className="chip" style={{ marginLeft: 'auto', background: 'var(--azul-claro)', color: 'var(--azul)' }}>La PCB envía cada 1 s mientras calibras</span>
      </div>

      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, color: '#334155', lineHeight: 1.6 }}>
        <li>Aplica una presión y espera a que la señal diga <strong>Estable</strong>.</li>
        <li>Escribe lo que marca el manómetro y pulsa <strong>Capturar punto</strong>.</li>
        <li>Repite con 3 a 5 presiones distintas, incluida 0.</li>
      </ol>

      <form onSubmit={capturar} style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'stretch' }}>
        <div style={{ flex: '1 1 180px', background: 'var(--menu)', color: '#fff', borderRadius: 14, padding: '16px 18px' }}>
          <div style={{ fontSize: 12, color: '#A9BCD8' }}>Señal en vivo</div>
          <div className="num" style={{ fontSize: 38, fontWeight: 600, letterSpacing: '-0.02em', marginTop: 4 }}>{senal === null ? '—' : `${num(senal, 3)} V`}</div>
          <div style={{ fontSize: 12, marginTop: 4, color: !pcb?.en_linea ? '#FCD34D' : estable ? '#4ADE80' : '#FCD34D' }}>
            {!pcb?.en_linea ? '● PCB sin conexión' : estable ? '● Estable' : '● Estabilizando…'}
          </div>
        </div>
        <div style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 10, justifyContent: 'flex-end' }}>
          <label className="campo">Presión en el manómetro (psi)
            <input inputMode="decimal" value={presion} onChange={(e) => setPresion(e.target.value)} placeholder="Ej. 50" style={{ fontSize: 18 }} />
          </label>
          <button type="submit" className="boton primario" disabled={senal === null || Number.isNaN(presionNum)}>Capturar punto</button>
        </div>
      </form>

      {puntos.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          <table className="tabla" style={{ flex: '1 1 220px', width: 'auto', fontSize: 13 }}>
            <thead><tr><th scope="col">#</th><th scope="col">Señal (V)</th><th scope="col">Manómetro (psi)</th><th scope="col"><span className="oculto">Quitar</span></th></tr></thead>
            <tbody>
              {puntos.map((pt, i) => (
                <tr key={i}>
                  <td>{i + 1}</td><td className="num">{num(pt.v, 3)}</td><td className="num">{num(pt.p, 1)}</td>
                  <td><button type="button" aria-label={`Quitar punto ${i + 1}`} onClick={() => setPuntos((ps) => ps.filter((_, j) => j !== i))} style={{ border: 0, background: 'none', cursor: 'pointer', fontSize: 16, color: 'var(--texto-3)' }}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Dispersion puntos={puntos} fit={fit} />
        </div>
      )}

      {fit && fit.pendiente > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <div className="caja-gris"><div className="dato-l">Pendiente</div><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>{num(fit.pendiente, 5)} V/psi</div></div>
          <div className="caja-gris"><div className="dato-l">Offset</div><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>{num(fit.offset, 4)} V</div></div>
          <div className={`aviso ${calTipo}`} style={{ display: 'block', padding: '10px 12px' }}>
            <div style={{ fontSize: 12 }}>R²</div><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>{num(fit.r2, 4)} · {calTexto}</div>
          </div>
        </div>
      )}
      {fit && fit.pendiente <= 0 && <div className="aviso error"><Alerta />La señal debe subir con la presión. Revisa los puntos.</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', borderTop: '1px solid var(--borde-suave)', paddingTop: 16 }}>
        <label className="campo" style={{ flex: '1 1 220px' }}>Nombre del sensor
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Sensor 10 bar #5" maxLength={100} />
        </label>
        <button type="button" className="boton" onClick={alTerminar}>Cancelar</button>
        <button type="button" className="boton primario" disabled={!puedeGuardar || guardando} onClick={guardar}>Guardar y asignar a {objetivo.entrada}</button>
      </div>
    </section>
  )
}

function Dispersion({ puntos, fit }) {
  const W = 240, H = 150, m = 18
  const ps = puntos.map((p) => p.p), vs = puntos.map((p) => p.v)
  const pMin = Math.min(0, ...ps), pMax = Math.max(...ps, 1)
  const vMin = Math.min(...vs, fit ? fit.offset : vs[0]), vMax = Math.max(...vs)
  const x = (p) => m + ((p - pMin) / (pMax - pMin || 1)) * (W - 2 * m)
  const y = (v) => H - m - ((v - vMin) / (vMax - vMin || 1)) * (H - 2 * m)
  return (
    <figure style={{ flex: '1 1 220px', margin: 0, border: '1px solid #E5EBF3', borderRadius: 12, padding: 12 }}>
      <figcaption className="sutil" style={{ fontSize: 12, marginBottom: 6 }}>Señal vs. presión</figcaption>
      <svg role="img" aria-label="Puntos de calibración y recta ajustada" viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 150 }}>
        <line x1={m} y1={H - m} x2={W - 4} y2={H - m} stroke="#CBD5E1" />
        <line x1={m} y1={4} x2={m} y2={H - m} stroke="#CBD5E1" />
        {fit && <line x1={x(pMin)} y1={y(fit.offset + fit.pendiente * pMin)} x2={x(pMax)} y2={y(fit.offset + fit.pendiente * pMax)} stroke="#93B4F5" strokeWidth="2" />}
        {puntos.map((p, i) => <circle key={i} cx={x(p.p)} cy={y(p.v)} r="4.5" fill="#1D4ED8" />)}
      </svg>
    </figure>
  )
}
