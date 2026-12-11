import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import Confirmar from '../componentes/Confirmar'
import { useApp } from '../componentes/Contexto'
import { GraficaTiempo, Mini } from '../componentes/Graficas'
import { Alerta, Mas } from '../componentes/Iconos'
import { colorRegistro, duracion, haceCuanto, num, VARIABLES } from '../formato'

const SIN_DATOS_S = 15 // a partir de aquí la tarjeta se marca en ámbar

export default function EnVivo() {
  const { estado, refrescar, avisar } = useApp()
  const [variable, setVariable] = useState('presion')
  const [minutos, setMinutos] = useState(10)
  const [finalizando, setFinalizando] = useState(null)
  const [ocupado, setOcupado] = useState(false)

  const registros = estado?.registros || []
  const pcbs = estado?.pcbs || []

  async function finalizar() {
    setOcupado(true)
    try {
      await api(`/api/registros/${finalizando.id}/finalizar`, { metodo: 'POST' })
      avisar(`«${finalizando.maquina}» finalizado`)
      await refrescar()
    } catch (e) {
      avisar(e.message, 'error')
    }
    setOcupado(false)
    setFinalizando(null)
  }

  const varInfo = VARIABLES.find((v) => v.clave === variable)
  const series = useMemo(() => {
    const desde = Date.now() - minutos * 60 * 1000
    return registros.map((r) => ({
      id: r.id, nombre: r.maquina, color: colorRegistro(r.id),
      puntos: r.serie.map((p) => ({ t: new Date(p.ts).getTime(), v: p[variable] })).filter((p) => p.t >= desde),
    }))
  }, [registros, variable, minutos])

  if (!estado) return <p className="sutil">Cargando…</p>

  return (
    <>
      <header className="encabezado">
        <div>
          <h1>En vivo</h1>
          <p>{registros.length === 0 ? 'Ninguna máquina registrando' : `${registros.length} ${registros.length === 1 ? 'máquina registrando' : 'máquinas registrando'}`} · se actualiza solo</p>
        </div>
        <div className="acciones">
          <Link to="/nuevo" className="boton primario"><Mas />Nuevo registro</Link>
        </div>
      </header>

      <section aria-label="Dispositivos" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {pcbs.length === 0 && <span className="sutil" style={{ fontSize: 13 }}>Aún no se ha conectado ninguna PCB.</span>}
        {pcbs.map((p) => {
          const enUso = Object.values(p.lecturas).filter((l) => l.registro_id).length
          return (
            <div key={p.id} className="tarjeta" style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, borderRadius: 12 }}>
              <span className="punto" style={{ width: 9, height: 9, background: p.en_linea ? 'var(--verde)' : '#94A3B8' }} />
              <strong>{p.nombre || p.id}</strong>
              <span className="sutil">{p.en_linea ? `En línea · ${enUso} de 6 entradas en uso` : `Sin conexión ${haceCuanto(p.segundos_sin_datos)}`}</span>
            </div>
          )
        })}
      </section>

      {registros.length === 0 ? (
        <div className="tarjeta vacio">
          <h2>No hay máquinas registrando</h2>
          <p>Conecta la máquina a una PCB y crea un registro para empezar a guardar datos.</p>
          <Link to="/nuevo" className="boton primario"><Mas />Nuevo registro</Link>
        </div>
      ) : (
        <section aria-label="Máquinas registrando" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 18 }}>
          {registros.map((r) => <TarjetaMaquina key={r.id} r={r} alFinalizar={() => setFinalizando(r)} />)}
        </section>
      )}

      {registros.length > 0 && (
        <section className="tarjeta" aria-label="Comparar máquinas" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <h2>Comparar en vivo</h2>
            <div className="segmentado" role="group" aria-label="Variable">
              {VARIABLES.map((v) => (
                <button key={v.clave} type="button" className={variable === v.clave ? 'sel' : ''} aria-pressed={variable === v.clave} onClick={() => setVariable(v.clave)}>{v.nombre}</button>
              ))}
            </div>
            <div className="segmentado" role="group" aria-label="Ventana de tiempo" style={{ marginLeft: 'auto' }}>
              {[10, 30, 60].map((m) => (
                <button key={m} type="button" className={minutos === m ? 'sel' : ''} aria-pressed={minutos === m} onClick={() => setMinutos(m)}>{m === 60 ? '1 h' : `${m} min`}</button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 13 }}>
            {series.filter((s) => s.puntos.some((p) => p.v != null)).map((s) => (
              <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 14, height: 3, background: s.color, borderRadius: 2 }} />{s.nombre}
              </span>
            ))}
          </div>
          <GraficaTiempo series={series} unidad={varInfo.unidad} dec={varInfo.dec} etiqueta={`${varInfo.nombre} de las máquinas registrando`} />
        </section>
      )}

      {finalizando && (
        <Confirmar
          titulo={`¿Finalizar «${finalizando.maquina}»?`}
          texto="Se deja de guardar datos de esta máquina y sus entradas quedan libres. Los datos registrados se conservan en el historial."
          boton="Finalizar" peligro ocupado={ocupado}
          alCancelar={() => setFinalizando(null)} alConfirmar={finalizar}
        />
      )}
    </>
  )
}

function TarjetaMaquina({ r, alFinalizar }) {
  const color = colorRegistro(r.id)
  const u = r.ultima || {}
  const sinDatos = r.segundos_sin_datos > SIN_DATOS_S
  const principal = r.entrada_presion ? VARIABLES[0] : VARIABLES[3]
  const valores = r.serie.slice(-120).map((p) => p[principal.clave])
  const detalle = [r.bateria && `Batería ${r.bateria}`, r.bomba && `Bomba ${r.bomba}`].filter(Boolean).join(' · ')

  return (
    <article className="tarjeta" style={{ display: 'flex', flexDirection: 'column', gap: 16, border: sinDatos ? '2px solid var(--ambar)' : undefined, padding: sinDatos ? 19 : 20 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <span style={{ width: 12, height: 12, borderRadius: 4, background: color, marginTop: 5, flex: 'none' }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ overflowWrap: 'anywhere' }}>{r.maquina}</h2>
          {detalle && <p className="sutil" style={{ marginTop: 4, fontSize: 13 }}>{detalle}</p>}
        </div>
        {sinDatos
          ? <span className="chip alerta"><Alerta width={12} height={12} />Sin datos {haceCuanto(r.segundos_sin_datos)}</span>
          : <span className="chip ok"><span className="punto" style={{ width: 7, height: 7, background: 'var(--verde)' }} />Registrando</span>}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <span className="etiqueta">{r.dispositivo_id}</span>
        {r.entrada_presion && <span className="etiqueta">Presión {r.entrada_presion} · {r.calibracion}</span>}
        {r.entrada_electrica && <span className="etiqueta">Eléctrico {r.entrada_electrica}</span>}
        <span className="num sutil" style={{ marginLeft: 'auto', fontSize: 12 }} title="Tiempo registrando">{duracion(r.duracion_s)}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '14px 10px' }}>
        <div style={{ gridColumn: 'span 3', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <div className="dato-l">{principal.nombre}</div>
            <div className="num" style={{ fontSize: 32, fontWeight: 600, letterSpacing: '-0.02em' }}>
              {num(u[principal.clave], principal.dec)} <small style={{ fontSize: 14, color: 'var(--texto-2)', fontWeight: 500 }}>{principal.unidad}</small>
            </div>
          </div>
          <Mini valores={valores} color={color} etiqueta={`${principal.nombre} de los últimos minutos`} />
        </div>
        {r.entrada_electrica ? (
          <>
            <Dato l="Voltaje" v={num(u.voltaje, 2)} u="V" />
            <Dato l="Corriente" v={num(u.corriente, 2)} u="A" />
            {r.entrada_presion ? <Dato l="Potencia" v={num(u.potencia, 1)} u="W" /> : <Dato l="Presión" texto="No se mide" />}
            <div className="caja-gris" style={{ gridColumn: 'span 3', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px' }}>
              <span className="sutil" style={{ fontSize: 13 }}>Energía consumida</span>
              <span className="num" style={{ fontSize: 16, fontWeight: 600 }}>{num(r.energia_wh, 1)} Wh</span>
            </div>
          </>
        ) : (
          <div className="sutil" style={{ gridColumn: 'span 3', fontSize: 13 }}>Solo se mide presión en esta máquina.</div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        <Link to={`/registro/${r.id}`} className="boton" style={{ flex: 1 }}>Ver gráficas</Link>
        <button type="button" className="boton peligro" style={{ flex: 1 }} onClick={alFinalizar}>Finalizar</button>
      </div>
    </article>
  )
}

function Dato({ l, v, u, texto }) {
  return (
    <div>
      <div className="dato-l">{l}</div>
      {texto ? <div className="sutil" style={{ fontSize: 14, paddingTop: 3 }}>{texto}</div>
        : <div className="dato-v num">{v} <small>{u}</small></div>}
    </div>
  )
}
