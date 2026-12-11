import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { duracion, hora, horaSeg, num } from '../formato'

const hhmm = (s) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h}:${String(m).padStart(2, '0')}`
}

/**
 * Gráfica de líneas. Cada serie trae sus propios puntos:
 * series = [{ id, nombre, color, puntos: [{ t, v: número|null }] }]
 * eje = 'hora' (t en ms) o 'transcurrido' (t en segundos desde el inicio)
 */
export function GraficaTiempo({ series, unidad, dec = 1, alto = 240, etiqueta, eje = 'hora' }) {
  const transcurrido = eje === 'transcurrido'
  const conDatos = series.filter((s) => s.puntos.some((p) => p.v !== null && p.v !== undefined))
  // Decimales del eje Y según el rango de los datos (evita "1,8 1,8 1,8")
  const vals = conDatos.flatMap((s) => s.puntos.map((p) => p.v)).filter((v) => v !== null && v !== undefined)
  const rangoY = vals.length ? Math.max(...vals) - Math.min(...vals) : 0
  const decY = rangoY < 0.5 ? 3 : rangoY < 5 ? 2 : rangoY < 50 ? 1 : 0
  // Eje X con segundos cuando la ventana es corta
  const ts = conDatos.flatMap((s) => s.puntos.map((p) => p.t))
  const corto = !transcurrido && ts.length && Math.max(...ts) - Math.min(...ts) < 15 * 60 * 1000
  if (!conDatos.length) {
    return <div className="caja-gris sutil" style={{ height: alto, display: 'grid', placeItems: 'center', fontSize: 13 }}>Sin datos en este intervalo</div>
  }
  return (
    <div role="img" aria-label={etiqueta} style={{ width: '100%', height: alto }}>
      <ResponsiveContainer>
        <LineChart margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#E5EBF3" vertical={false} />
          <XAxis
            dataKey="t" type="number" scale={transcurrido ? 'linear' : 'time'} domain={['dataMin', 'dataMax']}
            tickFormatter={(t) => (transcurrido ? hhmm(t) : corto ? horaSeg(t) : hora(t))} tick={{ fontSize: 11, fill: '#64748B' }} stroke="#CBD5E1" minTickGap={40}
            allowDuplicatedCategory={false}
          />
          <YAxis
            width={52} tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
            stroke="#CBD5E1" tickFormatter={(v) => num(v, decY)} domain={['auto', 'auto']}
          />
          <Tooltip
            labelFormatter={(t) => (transcurrido ? `${duracion(t)} desde el inicio` : horaSeg(t))}
            formatter={(v, n) => [`${num(v, dec)} ${unidad}`, n]}
            contentStyle={{ borderRadius: 10, border: '1px solid #DCE4F0', fontSize: 13 }}
          />
          {conDatos.map((s) => (
            <Line
              key={s.id} data={s.puntos} dataKey="v" name={s.nombre} stroke={s.color}
              strokeWidth={2.2} dot={false} isAnimationActive={false} connectNulls={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Mini gráfica sin ejes para las tarjetas en vivo. */
export function Mini({ valores, color, ancho = 150, alto = 44, etiqueta }) {
  const v = valores.filter((x) => x !== null && x !== undefined)
  if (v.length < 2) return <svg width={ancho} height={alto} aria-hidden="true" />
  const min = Math.min(...v)
  const max = Math.max(...v)
  const rango = max - min || 1
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * ancho},${alto - 4 - ((x - min) / rango) * (alto - 8)}`).join(' ')
  return (
    <svg role="img" aria-label={etiqueta} width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`}>
      <polyline fill="none" stroke={color} strokeWidth="2" points={pts} />
    </svg>
  )
}
