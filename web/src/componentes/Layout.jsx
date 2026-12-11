import { NavLink, Outlet } from 'react-router-dom'
import { useApp } from './Contexto'
import { Chip, Historial, Pulso } from './Iconos'

export default function Layout() {
  const { estado, sinConexion } = useApp()
  const activos = estado?.registros?.length || 0

  return (
    <div className="app">
      <aside className="menu">
        <NavLink to="/" className="marca">
          <span className="marca-logo"><Pulso width={20} height={20} stroke="#fff" /></span>
          <span>
            <span className="marca-nombre" style={{ display: 'block' }}>InnLAB</span>
            <span className="marca-sub">Laboratorio de Innovación</span>
          </span>
        </NavLink>
        <nav aria-label="Principal">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'activo' : '')}>
            <span className="punto" style={{ background: activos ? '#4ADE80' : '#64748B' }} />En vivo
            {activos > 0 && <span className="menu-contador num">{activos}</span>}
          </NavLink>
          <NavLink to="/historial" className={({ isActive }) => (isActive ? 'activo' : '')}>
            <Historial />Historial
          </NavLink>
          <NavLink to="/calibracion" className={({ isActive }) => (isActive ? 'activo' : '')}>
            <Chip />Dispositivos y calibración
          </NavLink>
        </nav>
        <div className="menu-pie">
          {sinConexion ? (
            <><span className="punto" style={{ background: '#F59E0B', marginRight: 6 }} />Sin conexión con el servidor</>
          ) : (
            <><span className="punto" style={{ background: '#4ADE80', marginRight: 6 }} />Servidor en línea<br />
              <span className="num" style={{ color: '#fff' }}>{window.location.host}</span></>
          )}
        </div>
      </aside>
      <main className="contenido">
        <Outlet />
      </main>
    </div>
  )
}
