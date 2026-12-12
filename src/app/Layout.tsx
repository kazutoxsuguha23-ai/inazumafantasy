import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthProvider'
import { NotificationsBell } from '../features/notifications/NotificationsBell'

export function Layout() {
  const { profile, signOut } = useAuth()
  return (
    <div className="shell">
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
      <main className="content">
        <Outlet />
      </main>
    </div>
  )
}
