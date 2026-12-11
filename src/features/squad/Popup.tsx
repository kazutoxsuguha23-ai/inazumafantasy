import { useEffect, type ReactNode } from 'react'

/** Ventana emergente con animación de zoom con rebote. Se cierra con la X, fuera de la ventana o Escape. */
export function Popup({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-back pop-back" onClick={onClose}>
      <div className={`modal pop${wide ? ' pop-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}
