import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useApp } from '../componentes/Contexto'
import { Alerta, Atras, Check, Grabar } from '../componentes/Iconos'
import { fecha, num } from '../formato'

const P = ['P1', 'P2', 'P3']
const E = ['E1', 'E2', 'E3']

export default function NuevoRegistro() {
  const { estado, avisar, refrescar } = useApp()
  const navegar = useNavigate()
  const [cals, setCals] = useState([])
  const [form, setForm] = useState({ maquina: '', bateria: '', bomba: '', responsable: '', observaciones: '' })
  const [pcbId, setPcbId] = useState(null)
  const [entP, setEntP] = useState(null)
  const [entE, setEntE] = useState(null)
  const [calId, setCalId] = useState(null)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => { api('/api/calibraciones').then(setCals).catch(() => setCals([])) }, [])

  const pcbs = estado?.pcbs || []
  const pcb = pcbs.find((p) => p.id === pcbId)

  // Elegir automáticamente la primera PCB en línea
  useEffect(() => {
    if (!pcbId) {
      const enLinea = pcbs.find((p) => p.en_linea)
      if (enLinea) setPcbId(enLinea.id)
    }
  }, [pcbs, pcbId])

  // Al cambiar de PCB, limpiar entradas
  function elegirPcb(id) { setPcbId(id); setEntP(null); setEntE(null); setCalId(null) }

  function elegirP(ent) {
    setEntP(ent)
    // Proponer la última calibración usada en esa entrada
    setCalId(ent ? pcb?.lecturas[ent]?.calibracion_id ?? null : null)
  }

  const cal = cals.find((c) => c.id === calId)
  const presionVivo = (ent) => {
    const l = pcb?.lecturas[ent]
    if (!l || l.senal_v === null || l.senal_v === undefined) return null
    const c = ent === entP && cal ? cal : cals.find((x) => x.id === l.calibracion_id)
    return c ? Math.max(0, (l.senal_v - c.offset) / c.pendiente) : l.presion
  }

  const estadoConexion = useMemo(() => {
    if (!pcb || (!entP && !entE)) return null
    if (!pcb.en_linea) return { tipo: 'alerta', texto: `${pcb.id} no está enviando datos. El registro empezará a guardar cuando se conecte.` }
    const faltan = []
    if (entE && pcb.lecturas[entE]?.voltaje == null) faltan.push(entE)
    if (entP && pcb.lecturas[entP]?.senal_v == null) faltan.push(entP)
    if (faltan.length) return { tipo: 'alerta', texto: `${faltan.join(' y ')} no responde. Revisa la conexión del sensor.` }
    return { tipo: 'ok', texto: `Llegan datos de ${[entP, entE].filter(Boolean).join(' y ')}: la máquina está bien conectada.` }
  }, [pcb, entP, entE])

  const listo = form.maquina.trim() && pcbId && (entP || entE) && (!entP || calId)

  async function iniciar(e) {
    e.preventDefault()
    if (!listo) return
    setEnviando(true)
    setError('')
    try {
      const limpio = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null]))
      await api('/api/registros', {
        metodo: 'POST',
        cuerpo: { ...limpio, dispositivo_id: pcbId, entrada_presion: entP, entrada_electrica: entE, calibracion_id: entP ? calId : null },
      })
      await refrescar()
      avisar(`Registrando «${form.maquina.trim()}»`)
      navegar('/')
    } catch (err) {
      setError(err.message)
      setEnviando(false)
    }
  }

  const cambiar = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  return (
    <>
      <header className="encabezado">
        <div>
          <Link to="/" style={{ fontSize: 13, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Atras width={14} height={14} />En vivo</Link>
          <h1 style={{ marginTop: 8 }}>Nuevo registro</h1>
          <p>Describe la máquina, elige dónde está conectada y empieza a registrar.</p>
        </div>
      </header>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 22, alignItems: 'flex-start' }}>
        <form onSubmit={iniciar} style={{ flex: '999 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>

          <fieldset className="tarjeta" style={{ margin: 0, padding: 22, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <legend style={{ fontSize: 15, fontWeight: 700, padding: '0 6px' }}>1 · La máquina</legend>
            <label className="campo" style={{ gridColumn: '1 / -1' }}>Máquina *
              <input value={form.maquina} onChange={cambiar('maquina')} placeholder="Ej. Fumigadora RC-20 Li" maxLength={150} required />
            </label>
            <label className="campo">Batería
              <input value={form.bateria} onChange={cambiar('bateria')} placeholder="Ej. 12 V 8 Ah" maxLength={150} />
            </label>
            <label className="campo">Bomba
              <input value={form.bomba} onChange={cambiar('bomba')} placeholder="Ej. Diafragma 70 psi" maxLength={150} />
            </label>
            <label className="campo">Responsable
              <input value={form.responsable} onChange={cambiar('responsable')} placeholder="Nombre del laboratorista" maxLength={100} />
            </label>
            <label className="campo" style={{ gridColumn: '1 / -1' }}>Observaciones
              <textarea rows={3} value={form.observaciones} onChange={cambiar('observaciones')} placeholder="Condiciones de la prueba, boquilla, carga…" style={{ resize: 'vertical' }} />
            </label>
          </fieldset>

          <fieldset className="tarjeta" style={{ margin: 0, padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <legend style={{ fontSize: 15, fontWeight: 700, padding: '0 6px' }}>2 · Dónde está conectada</legend>

            <Grupo titulo="Dispositivo">
              {pcbs.length === 0 && <p className="sutil" style={{ fontSize: 13 }}>Aún no se ha conectado ninguna PCB. Enciéndela y aparecerá aquí.</p>}
              <div className="opciones">
                {pcbs.map((p) => (
                  <button key={p.id} type="button" className={`opcion ${pcbId === p.id ? 'sel' : ''}`} aria-pressed={pcbId === p.id} onClick={() => elegirPcb(p.id)}>
                    <div className="t">{p.nombre || p.id}</div>
                    <div className="s" style={{ color: p.en_linea ? 'var(--verde-texto)' : undefined }}>{p.en_linea ? '● En línea' : 'Sin conexión'}</div>
                  </button>
                ))}
              </div>
            </Grupo>

            {pcb && (
              <>
                <Grupo titulo="Sensor de presión">
                  <div className="opciones" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
                    <button type="button" className={`opcion ${entP === null ? 'sel' : ''}`} aria-pressed={entP === null} onClick={() => elegirP(null)}><div className="t">No medir</div></button>
                    {P.map((ent) => {
                      const l = pcb.lecturas[ent]
                      const ocupada = !!l?.registro_id
                      return (
                        <button key={ent} type="button" disabled={ocupada} className={`opcion ${entP === ent ? 'sel' : ''}`} aria-pressed={entP === ent} onClick={() => elegirP(ent)}>
                          <div className="t">{ent}</div>
                          <div className="s num">{ocupada ? `En uso · ${l.maquina}` : `${num(presionVivo(ent), 1)} psi`}</div>
                        </button>
                      )
                    })}
                  </div>
                </Grupo>

                {entP && (
                  <div className="caja-gris" style={{ display: 'flex', flexDirection: 'column', gap: 10, background: '#F8FAFD', border: '1px solid #E5EBF3' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>Tipo de sensor de presión en {entP}</div>
                      <Link to="/calibracion" style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>Calibrar un sensor nuevo →</Link>
                    </div>
                    <div className="opciones" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
                      {cals.map((c) => (
                        <button key={c.id} type="button" className={`opcion ${calId === c.id ? 'sel' : ''}`} aria-pressed={calId === c.id} onClick={() => setCalId(c.id)}>
                          <div className="t">{c.nombre}</div>
                          <div className="s num">{c.predeterminada ? 'Predeterminada' : `R² ${num(c.r2, 4)} · ${fecha(c.creada).split(',')[0]}`}</div>
                        </button>
                      ))}
                    </div>
                    <p className="sutil" style={{ fontSize: 12 }}>
                      Lectura de {entP} con esta calibración: <strong className="num" style={{ color: 'var(--texto)' }}>{num(presionVivo(entP), 1)} psi</strong>. Confirma que coincide con lo que debería marcar.
                    </p>
                  </div>
                )}

                <Grupo titulo="Medición eléctrica (INA226)">
                  <div className="opciones" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
                    <button type="button" className={`opcion ${entE === null ? 'sel' : ''}`} aria-pressed={entE === null} onClick={() => setEntE(null)}><div className="t">No medir</div></button>
                    {E.map((ent) => {
                      const l = pcb.lecturas[ent]
                      const ocupada = !!l?.registro_id
                      return (
                        <button key={ent} type="button" disabled={ocupada} className={`opcion ${entE === ent ? 'sel' : ''}`} aria-pressed={entE === ent} onClick={() => setEntE(ent)}>
                          <div className="t">{ent}</div>
                          <div className="s num">{ocupada ? `En uso · ${l.maquina}` : l?.voltaje == null ? 'Sin lectura' : `${num(l.voltaje, 1)} V · ${num(l.corriente, 2)} A`}</div>
                        </button>
                      )
                    })}
                  </div>
                </Grupo>

                {estadoConexion && (
                  <div className={`aviso ${estadoConexion.tipo}`}>
                    {estadoConexion.tipo === 'ok' ? <Check width={18} height={18} /> : <Alerta width={18} height={18} />}
                    {estadoConexion.texto}
                  </div>
                )}
              </>
            )}
          </fieldset>

          {error && <div className="aviso error"><Alerta width={18} height={18} />{error}</div>}

          <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Link to="/" className="boton">Cancelar</Link>
            <button type="submit" className="boton primario" disabled={!listo || enviando}><Grabar />Iniciar registro</button>
          </div>
        </form>

        <aside style={{ flex: '1 1 280px', background: 'var(--menu)', color: '#fff', borderRadius: 16, padding: 22, display: 'flex', flexDirection: 'column', gap: 14, position: 'sticky', top: 20 }}>
          <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#A9BCD8' }}>Resumen</div>
          <div style={{ fontSize: 19, fontWeight: 700, overflowWrap: 'anywhere' }}>{form.maquina.trim() || 'Máquina sin nombre'}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14, color: '#DCE6F5' }}>
            <Fila l="Dispositivo" v={pcbId || '—'} />
            <Fila l="Presión" v={entP ? `${entP} · ${cal?.nombre || 'elige el sensor'}` : 'No se mide'} />
            <Fila l="Eléctrico" v={entE || 'No se mide'} />
            <Fila l="Se guarda cada" v="5 s" />
          </div>
          {!listo && (
            <p style={{ fontSize: 13, lineHeight: 1.5, color: '#A9BCD8' }}>
              {!form.maquina.trim() ? 'Escribe el nombre de la máquina.' : !pcbId ? 'Elige la PCB.' : !(entP || entE) ? 'Elige al menos una entrada.' : 'Elige el tipo de sensor de presión.'}
            </p>
          )}
        </aside>
      </div>
    </>
  )
}

const Grupo = ({ titulo, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div style={{ fontSize: 13, fontWeight: 600 }}>{titulo}</div>
    {children}
  </div>
)
const Fila = ({ l, v }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><span>{l}</span><strong style={{ textAlign: 'right' }}>{v}</strong></div>
)
