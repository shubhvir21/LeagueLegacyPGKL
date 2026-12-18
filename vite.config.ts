import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative base: works at the pgkl.com root and under /LeagueLegacyPGKL/
export default defineConfig({ plugins: [react()], base: './' })
