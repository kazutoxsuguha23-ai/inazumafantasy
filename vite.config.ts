import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' hace que la web funcione en https://usuario.github.io/cualquier-repositorio/
export default defineConfig({ base: './', plugins: [react()] })
