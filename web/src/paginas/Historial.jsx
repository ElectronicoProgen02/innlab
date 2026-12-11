import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Buscar } from '../componentes/Iconos'
import { colorRegistro, duracionCorta, fecha, num } from '../formato'

const RANGOS = [
  { id: '7', nombre: 'Últimos 7 días', dias: 7 },
  { id: '30', nombre: 'Últimos 30 días', dias: 30 },
  { id: 'todo', nombre: 'Todo', dias: null },
]

export default function Historial() {
  const navegar = useNavigate()
  const [q, setQ] = useState('')
  const [rango, setRango] = useState('30')
  const [estadoFiltro, setEstadoFiltro] = useState('')
  const [lista, setLista] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const t = setTimeout(async () => {
      const p = new URLSearchParams({ limite: '300' })
      if (q.trim()) p.set('q', q.trim())
      if (estadoFiltro) p.set('estado', estadoFiltro)
      const r = RANGOS.find((x) => x.id === rango)
      if (r.dias) p.set('desde', new Date(Date.now() - r.dias * 86400000).toISOString())
      try {
        setLista(await api(`/api/registros?${p}`))
        setError('')
      } catch (e) {
        setError(e.message)
      }
    }, 250)
    return () => clearTimeout(t)
  }, [q, rango, estadoFiltro])

  return (
    <>
      <header className="encabezado">
        <div>
          <h1>Historial</h1>
          <p>Todos los registros, terminados y en curso. Abre uno para ver sus gráficas y descargar el CSV.</p>
        </div>
      </header>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <label style={{ flex: '1 1 280px', display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1px solid var(--borde-input)', borderRadius: 10, padding: '0 12px' }}>
          <Buscar style={{ color: 'var(--texto-2)' }} />
          <span className="oculto">Buscar</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar máquina, batería, bomba, responsable…"
            style={{ border: 0, outline: 0, font: 'inherit', fontSize: 14, padding: '11px 0', flex: 1, minWidth: 0 }} />
        </label>
        <div className="segmentado" role="group" aria-label="Rango de fechas">
          {RANGOS.map((r) => <button key={r.id} type="button" className={rango === r.id ? 'sel' : ''} aria-pressed={rango === r.id} onClick={() => setRango(r.id)}>{r.nombre}</button>)}
        </div>
        <div className="segmentado" role="group" aria-label="Estado">
          {[['', 'Todos'], ['activo', 'En curso'], ['terminado', 'Terminados']].map(([v, n]) => (
            <button key={v} type="button" className={estadoFiltro === v ? 'sel' : ''} aria-pressed={estadoFiltro === v} onClick={() => setEstadoFiltro(v)}>{n}</button>
          ))}
        </div>
      </div>

      {error && <div className="aviso error">{error}</div>}

      {lista && lista.length === 0 ? (
        <div className="tarjeta vacio"><h2>No hay registros</h2><p>Prueba con otro rango de fechas o con otra búsqueda.</p></div>
      ) : (
        <div className="tabla-caja">
          <table className="tabla">
            <thead>
              <tr>
                <th scope="col" style={{ width: '32%' }}>Máquina</th>
                <th scope="col" style={{ width: '16%' }}>Conexión</th>
                <th scope="col" style={{ width: '15%' }}>Inicio</th>
                <th scope="col" style={{ width: '12%' }}>Duración</th>
                <th scope="col" style={{ width: '11%' }}>Energía</th>
                <th scope="col" style={{ width: '14%' }}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {!lista && <tr><td colSpan={6} className="sutil">Cargando…</td></tr>}
              {lista?.map((r) => {
                const detalle = [r.bateria && `Batería ${r.bateria}`, r.bomba && `Bomba ${r.bomba}`].filter(Boolean).join(' · ')
                return (
                  <tr key={r.id} className="clic" onClick={() => navegar(`/registro/${r.id}`)}>
                    <td>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        <span style={{ width: 10, height: 10, borderRadius: 3, background: colorRegistro(r.id), marginTop: 5, flex: 'none' }} />
                        <div>
                          <a href={`/registro/${r.id}`} onClick={(e) => { e.preventDefault(); navegar(`/registro/${r.id}`) }} style={{ color: 'var(--texto)', fontWeight: 600, textDecoration: 'none' }}>{r.maquina}</a>
                          {detalle && <div className="sutil" style={{ fontSize: 12, marginTop: 2 }}>{detalle}</div>}
                        </div>
                      </div>
                    </td>
                    <td style={{ fontSize: 13, color: '#334155' }}>{[r.dispositivo_id, r.entrada_presion, r.entrada_electrica].filter(Boolean).join(' · ')}</td>
                    <td className="num" style={{ fontSize: 13 }}>{fecha(r.inicio)}</td>
                    <td className="num" style={{ fontSize: 13 }}>{duracionCorta(r.duracion_s)}</td>
                    <td className="num" style={{ fontSize: 13 }}>{r.entrada_electrica ? `${num(r.energia_wh, 1)} Wh` : '—'}</td>
                    <td>{r.activo ? <span className="chip ok">● Registrando</span> : <span className="chip gris">Terminado</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
