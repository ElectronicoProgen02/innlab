export default function Confirmar({ titulo, texto, boton = 'Confirmar', peligro, alCancelar, alConfirmar, ocupado }) {
  return (
    <div className="velo" role="dialog" aria-modal="true" aria-labelledby="titulo-confirmar">
      <div className="modal">
        <h2 id="titulo-confirmar">{titulo}</h2>
        {texto && <p className="sutil" style={{ fontSize: 14, lineHeight: 1.5 }}>{texto}</p>}
        <div className="botones">
          <button type="button" className="boton" onClick={alCancelar} autoFocus>Cancelar</button>
          <button type="button" className={`boton ${peligro ? 'peligro' : 'primario'}`} onClick={alConfirmar} disabled={ocupado}>{boton}</button>
        </div>
      </div>
    </div>
  )
}
