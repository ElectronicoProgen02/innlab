import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, urlCsv } from '../api'
import Confirmar from '../componentes/Confirmar'
import { useApp } from '../componentes/Contexto'
import { GraficaTiempo } from '../componentes/Graficas'
import { Alerta, Atras, Descargar } from '../componentes/Iconos'
import { aInputLocal, colorRegistro, deInputLocal, duracionCorta, fecha, num, VARIABLES } from '../formato'

export default function DetalleRegistro() {
  const { id } = useParams()
  const navegar = useNavigate()
  const { avisar, pedirPin, refrescar } = useApp()
  const [reg, setReg] = useState(null)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [otros, setOtros] = useState([])
  const [comparar, setComparar] = useState([]) // [{reg, datos}]
  const [ventana, setVentana] = useState(null) // 'editar' | 'calibracion' | 'borrar' | 'finalizar' | 'comparar'
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')

  const cargar = useCallback(async () => {
    try {
      const [r, d] = await Promise.all([api(`/api/registros/${id}`), api(`/api/registros/${id}/mediciones`)])
      setReg(r)
      setDatos(d)
      setError('')
      return r
    } catch (e) {
      setError(e.message)
    }
  }, [id])

  useEffect(() => {
    let timer
    let vivo = true
    setReg(null); setDatos(null); setComparar([])
    cargar().then((r) => {
      if (!r || !vivo) return
      setDesde(aInputLocal(r.inicio))
      setHasta(r.fin ? aInputLocal(r.fin) : '')
      if (r.activo) timer = setInterval(cargar, 5000)
    })
    return () => { vivo = false; clearInterval(timer) }
  }, [cargar])

  useEffect(() => { api('/api/registros?limite=100').then(setOtros).catch(() => {}) }, [])

  async function agregarComparacion(otroId) {
    const r = otros.find((o) => o.id === otroId)
    const d = await api(`/api/registros/${otroId}/mediciones`)
    setComparar((c) => [...c, { reg: r, datos: d }])
    setVentana(null)
  }

  const conjuntos = useMemo(() => (reg && datos ? [{ reg, datos }, ...comparar] : []), [reg, datos, comparar])

  if (error) return <div className="aviso error"><Alerta />{error}</div>
  if (!reg || !datos) return <p className="sutil">Cargando…</p>

  const res = datos.resumen
  const detalle = [reg.bateria && `Batería ${reg.bateria}`, reg.bomba && `Bomba ${reg.bomba}`, reg.responsable && `Responsable: ${reg.responsable}`].filter(Boolean).join(' · ')
  const variables = VARIABLES.filter((v) => (v.clave === 'presion' ? reg.entrada_presion : reg.entrada_electrica))

  async function conPin(motivo, accion) {
    const pin = await pedirPin(motivo)
    if (!pin) return
    try { await accion(pin) } catch (e) { avisar(e.message, 'error') }
  }

  return (
    <>
      <header className="encabezado">
        <div style={{ minWidth: 0 }}>
          <Link to="/historial" style={{ fontSize: 13, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Atras width={14} height={14} />Historial</Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
            <span style={{ width: 14, height: 14, borderRadius: 4, background: colorRegistro(reg.id) }} />
            <h1 style={{ overflowWrap: 'anywhere' }}>{reg.maquina}</h1>
            {reg.activo ? <span className="chip ok">● Registrando</span> : <span className="chip gris">Terminado</span>}
          </div>
          <p style={{ lineHeight: 1.5 }}>
            {detalle && <>{detalle}<br /></>}
            {[reg.dispositivo_id, reg.entrada_presion && `${reg.entrada_presion} (${reg.calibracion})`, reg.entrada_electrica].filter(Boolean).join(' · ')}
            {' · '}Inicio {fecha(reg.inicio)} · {reg.activo ? 'en curso' : `fin ${fecha(reg.fin)}`} · {duracionCorta(reg.duracion_s)}
          </p>
          {reg.observaciones && <p className="sutil" style={{ fontSize: 13, marginTop: 6, whiteSpace: 'pre-line' }}>{reg.observaciones}</p>}
        </div>
        <div className="acciones">
          <button type="button" className="boton" onClick={() => setVentana('editar')}>Editar datos</button>
          <button type="button" className="boton" onClick={() => setVentana('comparar')}>Comparar con…</button>
          {reg.activo
            ? <button type="button" className="boton peligro" onClick={() => setVentana('finalizar')}>Finalizar</button>
            : <button type="button" className="boton peligro" onClick={() => setVentana('borrar')}>Borrar</button>}
        </div>
      </header>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
        {reg.entrada_presion && <Resumen l="Presión promedio" v={`${num(res.presion_prom, 1)} psi`} />}
        {reg.entrada_presion && <Resumen l="Presión máxima" v={`${num(res.presion_max, 1)} psi`} />}
        {reg.entrada_electrica && <Resumen l="Voltaje inicial → final" v={`${num(res.voltaje_inicial, 2)} → ${num(res.voltaje_final, 2)} V`} />}
        {reg.entrada_electrica && <Resumen l="Potencia promedio" v={`${num(res.potencia_prom, 1)} W`} />}
        {reg.entrada_electrica && <Resumen l="Energía" v={`${num(res.energia_wh, 2)} Wh`} />}
        <Resumen l="Mediciones" v={num(res.n, 0)} />
      </section>

      {comparar.length > 0 && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <span className="sutil">Comparando desde el inicio de cada prueba:</span>
          {conjuntos.map(({ reg: r }, i) => (
            <span key={r.id} className="etiqueta" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 12, height: 3, background: colorRegistro(r.id) }} />{r.maquina} · {fecha(r.inicio).split(',')[0]}
              {i > 0 && <button type="button" aria-label={`Quitar ${r.maquina}`} onClick={() => setComparar((c) => c.filter((x) => x.reg.id !== r.id))} style={{ border: 0, background: 'none', cursor: 'pointer', fontSize: 15, color: 'var(--texto-3)' }}>×</button>}
            </span>
          ))}
        </div>
      )}

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 14 }}>
        {variables.map((v) => (
          <figure key={v.clave} className="tarjeta" style={{ margin: 0, padding: '14px 16px' }}>
            <figcaption style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{v.nombre} ({v.unidad})</figcaption>
            <GraficaTiempo
              eje="transcurrido" alto={220} unidad={v.unidad} dec={v.dec}
              etiqueta={`${v.nombre} durante el registro`}
              series={conjuntos.map(({ reg: r, datos: d }) => ({
                id: r.id, nombre: r.maquina, color: colorRegistro(r.id),
                puntos: d.puntos.map((p) => ({ t: p.t_s, v: p[v.clave] })),
              }))}
            />
          </figure>
        ))}
        {reg.entrada_electrica && (
          <figure className="tarjeta" style={{ margin: 0, padding: '14px 16px' }}>
            <figcaption style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Energía acumulada (Wh)</figcaption>
            <GraficaTiempo
              eje="transcurrido" alto={220} unidad="Wh" dec={2} etiqueta="Energía acumulada durante el registro"
              series={conjuntos.map(({ reg: r, datos: d }) => ({
                id: r.id, nombre: r.maquina, color: colorRegistro(r.id),
                puntos: d.puntos.map((p) => ({ t: p.t_s, v: p.energia_wh })),
              }))}
            />
          </figure>
        )}
      </section>

      <section className="tarjeta" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <h2 style={{ flex: '1 1 100%' }}>Descargar datos</h2>
        <label className="campo">Desde
          <input type="datetime-local" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label className="campo">Hasta
          <input type="datetime-local" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <span className="sutil" style={{ fontSize: 12, paddingBottom: 14 }}>{hasta ? '' : 'Sin "hasta": hasta el último dato'}</span>
        <a className="boton primario" style={{ marginLeft: 'auto' }} href={urlCsv(reg.id, deInputLocal(desde), deInputLocal(hasta))}>
          <Descargar />Descargar CSV
        </a>
        <p className="sutil" style={{ flex: '1 1 100%', fontSize: 12 }}>
          Columnas: fecha y hora · tiempo transcurrido · presión (psi) · señal (V) · voltaje (V) · corriente (A) · potencia (W) · energía acumulada (Wh). Separado por punto y coma, con coma decimal, listo para Excel.
        </p>
        {reg.entrada_presion && (
          <p style={{ flex: '1 1 100%', fontSize: 12 }}>
            ¿Se usó el sensor equivocado? <button type="button" onClick={() => setVentana('calibracion')} style={{ border: 0, background: 'none', color: 'var(--azul)', font: 'inherit', fontWeight: 600, cursor: 'pointer', padding: 0 }}>Recalcular la presión con otra calibración</button>
          </p>
        )}
      </section>

      {ventana === 'editar' && <VentanaEditar reg={reg} alCerrar={() => setVentana(null)} alGuardar={async (cambios) => {
        try {
          await api(`/api/registros/${reg.id}`, { metodo: 'PATCH', cuerpo: cambios })
          avisar('Datos actualizados'); setVentana(null); cargar(); refrescar()
        } catch (e) { avisar(e.message, 'error') }
      }} />}

      {ventana === 'comparar' && (
        <div className="velo" role="dialog" aria-modal="true" aria-labelledby="t-comparar">
          <div className="modal" style={{ width: 'min(520px, 100%)' }}>
            <h2 id="t-comparar">Comparar con otro registro</h2>
            <p className="sutil" style={{ fontSize: 13 }}>Las gráficas se alinean desde el inicio de cada prueba.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 360, overflowY: 'auto' }}>
              {otros.filter((o) => !conjuntos.some((c) => c.reg.id === o.id)).map((o) => (
                <button key={o.id} type="button" className="opcion" onClick={() => agregarComparacion(o.id)}>
                  <div className="t">{o.maquina}</div>
                  <div className="s">{[o.bateria, o.bomba].filter(Boolean).join(' · ')} · {fecha(o.inicio)} · {duracionCorta(o.duracion_s)}</div>
                </button>
              ))}
            </div>
            <div className="botones"><button type="button" className="boton" onClick={() => setVentana(null)}>Cerrar</button></div>
          </div>
        </div>
      )}

      {ventana === 'calibracion' && <VentanaRecalcular reg={reg} alCerrar={() => setVentana(null)} alElegir={(calId) =>
        conPin('Recalcular cambia la presión guardada de todo el registro.', async (pin) => {
          await api(`/api/registros/${reg.id}/recalcular`, { metodo: 'POST', cuerpo: { calibracion_id: calId }, pin })
          avisar('Presión recalculada'); setVentana(null); cargar()
        })} />}

      {ventana === 'finalizar' && (
        <Confirmar titulo={`¿Finalizar «${reg.maquina}»?`} texto="Se deja de guardar datos de esta máquina y sus entradas quedan libres."
          boton="Finalizar" peligro alCancelar={() => setVentana(null)}
          alConfirmar={async () => {
            try { await api(`/api/registros/${reg.id}/finalizar`, { metodo: 'POST' }); avisar('Registro finalizado'); refrescar(); cargar() } catch (e) { avisar(e.message, 'error') }
            setVentana(null)
          }} />
      )}

      {ventana === 'borrar' && (
        <Confirmar titulo={`¿Borrar «${reg.maquina}»?`} texto="Se borran el registro y todas sus mediciones. No se puede deshacer."
          boton="Borrar definitivamente" peligro alCancelar={() => setVentana(null)}
          alConfirmar={() => conPin('Borrar un registro requiere el PIN.', async (pin) => {
            await api(`/api/registros/${reg.id}`, { metodo: 'DELETE', pin })
            avisar('Registro borrado'); navegar('/historial')
          })} />
      )}
    </>
  )
}

const Resumen = ({ l, v }) => (
  <div className="tarjeta" style={{ padding: '12px 14px' }}>
    <div className="dato-l">{l}</div>
    <div className="num" style={{ fontSize: 19, fontWeight: 600, marginTop: 2 }}>{v}</div>
  </div>
)

function VentanaEditar({ reg, alCerrar, alGuardar }) {
  const [f, setF] = useState({ maquina: reg.maquina, bateria: reg.bateria || '', bomba: reg.bomba || '', responsable: reg.responsable || '', observaciones: reg.observaciones || '' })
  const c = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  return (
    <div className="velo" role="dialog" aria-modal="true" aria-labelledby="t-editar">
      <form className="modal" style={{ width: 'min(520px, 100%)' }} onSubmit={(e) => {
        e.preventDefault()
        alGuardar(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || (k === 'maquina' ? reg.maquina : null)])))
      }}>
        <h2 id="t-editar">Editar datos de la máquina</h2>
        <label className="campo">Máquina<input value={f.maquina} onChange={c('maquina')} required maxLength={150} /></label>
        <label className="campo">Batería<input value={f.bateria} onChange={c('bateria')} maxLength={150} /></label>
        <label className="campo">Bomba<input value={f.bomba} onChange={c('bomba')} maxLength={150} /></label>
        <label className="campo">Responsable<input value={f.responsable} onChange={c('responsable')} maxLength={100} /></label>
        <label className="campo">Observaciones<textarea rows={3} value={f.observaciones} onChange={c('observaciones')} /></label>
        <div className="botones">
          <button type="button" className="boton" onClick={alCerrar}>Cancelar</button>
          <button type="submit" className="boton primario">Guardar</button>
        </div>
      </form>
    </div>
  )
}

function VentanaRecalcular({ reg, alCerrar, alElegir }) {
  const [cals, setCals] = useState([])
  useEffect(() => { api('/api/calibraciones').then(setCals) }, [])
  return (
    <div className="velo" role="dialog" aria-modal="true" aria-labelledby="t-recalc">
      <div className="modal" style={{ width: 'min(520px, 100%)' }}>
        <h2 id="t-recalc">Recalcular la presión</h2>
        <p className="sutil" style={{ fontSize: 13 }}>Hoy usa «{reg.calibracion}». Elige el sensor que realmente estaba conectado; la presión de todo el registro se recalcula desde la señal guardada.</p>
        <div className="opciones">
          {cals.filter((c) => c.id !== reg.calibracion_id).map((c) => (
            <button key={c.id} type="button" className="opcion" onClick={() => alElegir(c.id)}>
              <div className="t">{c.nombre}</div><div className="s">{c.predeterminada ? 'Predeterminada' : `R² ${num(c.r2, 4)}`}</div>
            </button>
          ))}
        </div>
        <div className="botones"><button type="button" className="boton" onClick={alCerrar}>Cancelar</button></div>
      </div>
    </div>
  )
}
