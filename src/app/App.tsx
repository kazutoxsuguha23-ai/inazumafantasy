import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthProvider'
import { AuthPage } from '../features/auth/AuthPage'
import { HomePage } from '../features/home/HomePage'
import { ProfilePage } from '../features/profile/ProfilePage'
import { UsersPage } from '../features/admin/UsersPage'
import { CardsPage } from '../features/catalog/CardsPage'
import { CardDetailPage } from '../features/catalog/CardDetailPage'
import { TeamsPage } from '../features/catalog/TeamsPage'
import { TechniquesPage } from '../features/catalog/TechniquesPage'
import { LeaguesPage } from '../features/squad/LeaguesPage'
import { MatchesPage } from '../features/matches/MatchesPage'
import { AdminLayout } from '../features/admin/AdminLayout'
import { AdminHome } from '../features/admin/AdminHome'
import { AdminLeagues } from '../features/admin/AdminLeagues'
import { AdminCatalog } from '../features/admin/AdminCatalog'
import { AdminAudit } from '../features/admin/AdminAudit'
import { TradesPage } from '../features/trades/TradesPage'
import { LeagueLayout, LeagueStandings, LeagueSummary, LeagueTeam } from '../features/squad/LeaguePage'
import { MarketPage } from '../features/market/MarketPage'
import { PujasPage } from '../features/market/PujasPage'
import { TechMarketPage } from '../features/market/TechMarketPage'
import { EconomyPage } from '../features/market/EconomyPage'
import { Layout } from './Layout'

export function App() {
  const { loading, profile } = useAuth()
  if (loading) return <main className="centered"><p>Cargando…</p></main>
  if (!profile) return <AuthPage />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="ligas" element={<LeaguesPage />} />
        <Route path="liga/:id" element={<LeagueLayout />}>
          <Route index element={<LeagueSummary />} />
          <Route path="equipo" element={<LeagueTeam />} />
          <Route path="mercado" element={<MarketPage />} />
          <Route path="pujas" element={<PujasPage />} />
          <Route path="partidos" element={<MatchesPage />} />
          <Route path="intercambios" element={<TradesPage />} />
          <Route path="clasificacion" element={<LeagueStandings />} />
          <Route path="tecnicas" element={<TechMarketPage />} />
          <Route path="economia" element={<EconomyPage />} />
        </Route>
        <Route path="equipo/*" element={<Navigate to="/ligas" replace />} />
        <Route path="personajes" element={<CardsPage />} />
        <Route path="personajes/:id" element={<CardDetailPage />} />
        <Route path="equipos" element={<TeamsPage />} />
        <Route path="tecnicas" element={<TechniquesPage />} />
        <Route path="perfil" element={<ProfilePage />} />
        {/* Ocultar la ruta es comodidad: la protección real está en la base de datos. */}
        {profile.role === 'admin' && (
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<AdminHome />} />
            <Route path="usuarios" element={<UsersPage />} />
            <Route path="ligas" element={<AdminLeagues />} />
            <Route path="catalogo" element={<AdminCatalog />} />
            <Route path="auditoria" element={<AdminAudit />} />
          </Route>
        )}
        <Route path="usuarios" element={<Navigate to="/admin/usuarios" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
