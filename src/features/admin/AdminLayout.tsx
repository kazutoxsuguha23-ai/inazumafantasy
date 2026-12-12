import { NavLink, Outlet } from 'react-router-dom'

export function AdminLayout() {
  return (
    <section>
      <h1>Administración</h1>
      <nav className="tabs" aria-label="Zona de administración">
        <NavLink to="/admin" end>Resumen</NavLink>
        <NavLink to="/admin/usuarios">Usuarios</NavLink>
        <NavLink to="/admin/ligas">Ligas</NavLink>
        <NavLink to="/admin/catalogo">Catálogo</NavLink>
        <NavLink to="/admin/auditoria">Auditoría</NavLink>
      </nav>
      <Outlet />
    </section>
  )
}
