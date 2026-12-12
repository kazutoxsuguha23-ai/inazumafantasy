import { Suspense } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthProvider'
import { NotificationsBell } from '../features/notifications/NotificationsBell'

export function Layout() {
  const { profile, signOut } = useAuth()
  const { pathname } = useLocation()
  return (
    <div className="shell">
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      <aside className="sidebar">
        <p className="brand">Inazuma <span>Fantasy</span></p>
        <nav aria-label="Principal">
          <NavLink to="/" end>Inicio</NavLink>
          <NavLink to="/ligas">Ligas</NavLink>
          <NavLink to="/personajes">Personajes</NavLink>
          <NavLink to="/equipos">Equipos</NavLink>
          <NavLink to="/tecnicas">Técnicas</NavLink>
          <NavLink to="/perfil">Perfil</NavLink>
          {profile?.role === 'admin' && <NavLink to="/admin">Administración</NavLink>}
        </nav>
      </aside>
      <header className="topbar">
        {profile && <NotificationsBell userId={profile.id} />}
        <span>{profile?.display_name}{profile?.role === 'admin' && <em className="badge">Admin</em>}</span>
        <button type="button" onClick={signOut}>Cerrar sesión</button>
      </header>
      <main className="content" id="contenido" tabIndex={-1}>
        <Suspense fallback={<p className="muted" role="status">Cargando…</p>}>
          <div key={pathname} className="page-in"><Outlet /></div>
        </Suspense>
      </main>
    </div>
  )
}
