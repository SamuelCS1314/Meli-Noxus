import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Em desenvolvimento, /api/... vai para a FastAPI (uvicorn Api:app --port 8000)
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
});
