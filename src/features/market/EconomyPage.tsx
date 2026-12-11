import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import type { LeagueDetail } from '../squad/LeaguePage'

type Row = { id: number; kind: string; amount: number; balance_after: number; note: string | null; created_at: string; card_name: string | null; technique_name: string | null }
type History = { budget: number; income_percent: number; team_value: number; rows: Row[] }
const KINDS: Record<string, string> = {
  initial: 'Presupuesto inicial', purchase_card: 'Fichaje', sale_card: 'Venta', purchase_technique: 'Técnica comprada',
  daily_income: 'Ingreso diario', adjustment: 'Ajuste', bid_hold: 'Puja (dinero retenido)', bid_release: 'Puja devuelta', auction_win: 'Puja ganada',
}

export function EconomyPage() {
  const { d } = useOutletContext<{ d: LeagueDetail }>()
  const [h, setH] = useState<History | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { rpc<History>('economy_history', { p_league: d.league.id, p_limit: 100 }).then(setH).catch((e) => setError(errorMessage(e))) }, [d.league.id])
  if (!h) return error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>
  return (
    <>
      <div className="panel valuation">
        <div><span className="muted">Caja</span><strong>{formatMoney(h.budget)}</strong></div>
        <div><span className="muted">Valor de la plantilla</span><strong>{formatMoney(h.team_value)}</strong></div>
        <div><span className="muted">Ingreso diario aprox.</span><strong>{formatMoney(Math.floor(h.team_value * h.income_percent / 100))}</strong></div>
      </div>
      <h2>Historial</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Operación</th><th>Detalle</th><th>Importe</th><th>Saldo</th></tr></thead>
          <tbody>
            {h.rows.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.created_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td>{KINDS[r.kind] ?? r.kind}</td>
                <td>{r.card_name ?? r.technique_name ?? r.note ?? ''}</td>
                <td className={r.amount < 0 ? 'neg' : 'pos'}>{r.amount < 0 ? '−' : '+'}{formatMoney(Math.abs(r.amount))}</td>
                <td>{formatMoney(r.balance_after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
