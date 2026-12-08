import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthProvider'
import { AuthPage } from '../features/auth/AuthPage'
import { HomePage } from '../features/home/HomePage'
import { ProfilePage } from '../features/profile/ProfilePage'
import { UsersPage } from '../features/admin/UsersPage'
import { Layout } from './Layout'

export function App() {
  const { loading, profile } = useAuth()
  if (loading) return <main className="centered"><p>Cargando…</p></main>
  if (!profile) return <AuthPage />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="perfil" element={<ProfilePage />} />
        {/* Ocultar la ruta es comodidad: la protección real está en la base de datos. */}
        {profile.role === 'admin' && <Route path="usuarios" element={<UsersPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
