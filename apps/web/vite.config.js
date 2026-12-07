import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // CLIENT_URL in the API's .env must match this exactly (CORS and the login redirect)
  server: { port: 5173, strictPort: true },
});