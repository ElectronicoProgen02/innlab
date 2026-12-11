// Iconos de trazo (sin emoji). aria-hidden: siempre van junto a un texto.
const base = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }

export const Pulso = (p) => <svg {...base} {...p}><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>
export const Mas = (p) => <svg {...base} strokeWidth={2.5} {...p}><path d="M12 5v14M5 12h14" /></svg>
export const Historial = (p) => <svg {...base} {...p}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg>
export const Chip = (p) => <svg {...base} {...p}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 9h6v6H9z" /><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3" /></svg>
export const Alerta = (p) => <svg {...base} strokeWidth={2.5} {...p}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
export const Check = (p) => <svg {...base} strokeWidth={2.5} {...p}><path d="M20 6 9 17l-5-5" /></svg>
export const Descargar = (p) => <svg {...base} {...p}><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
export const Buscar = (p) => <svg {...base} {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
export const Grabar = (p) => <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}><circle cx="12" cy="12" r="7" /></svg>
export const Candado = (p) => <svg {...base} {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
export const Atras = (p) => <svg {...base} {...p}><path d="M15 18l-6-6 6-6" /></svg>
