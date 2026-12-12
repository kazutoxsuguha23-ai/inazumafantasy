import { useEffect, useState } from 'react'
import { rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'

type Row = { id: number; created_at: string; action: string; admin: string | null; details: Record<string, unknown> }
type Res = { total: number; actions: string[]; rows: Row[] }
const PAGE = 50

export function AdminAudit() {
  const [action, setAction] = useState('')
  const [page, setPage] = useState(0)
  const [r, setR] = useState<Res | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { rpc<Res>('admin_audit', { p_limit: PAGE, p_offset: page * PAGE, p_action: action || null }).then(setR).catch((e) => setErr(errorMessage(e))) }, [action, page])
  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      <label>Filtrar por acción<select value={action} onChange={(e) => { setAction(e.target.value); setPage(0) }}>
        <option value="">Todas</option>{r?.actions.map((a) => <option key={a} value={a}>{a}</option>)}</select></label>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Fecha</th><th>Administrador</th><th>Acción</th><th>Detalle</th></tr></thead>
        <tbody>{r?.rows.map((x) => (
          <tr key={x.id}><td>{new Date(x.created_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'medium' })}</td><td>{x.admin ?? '—'}</td><td>{x.action}</td>
            <td><code className="small">{JSON.stringify(x.details)}</code></td></tr>
        ))}</tbody>
      </table></div>
      <div className="toolbar">
        <button disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button>
        <span className="muted">{r ? `${r.total} registros · página ${page + 1}` : ''}</span>
        <button disabled={!r || (page + 1) * PAGE >= r.total} onClick={() => setPage(page + 1)}>Siguiente</button>
      </div>
    </>
  )
}
