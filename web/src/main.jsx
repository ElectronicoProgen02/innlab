import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProveedorApp } from './componentes/Contexto'
import Layout from './componentes/Layout'
import Calibracion from './paginas/Calibracion'
import DetalleRegistro from './paginas/DetalleRegistro'
import EnVivo from './paginas/EnVivo'
import Historial from './paginas/Historial'
import NuevoRegistro from './paginas/NuevoRegistro'
import './estilos.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ProveedorApp>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<EnVivo />} />
            <Route path="nuevo" element={<NuevoRegistro />} />
            <Route path="historial" element={<Historial />} />
            <Route path="registro/:id" element={<DetalleRegistro />} />
            <Route path="calibracion" element={<Calibracion />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </ProveedorApp>
    </BrowserRouter>
  </React.StrictMode>,
)
