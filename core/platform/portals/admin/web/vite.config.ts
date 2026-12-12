import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Admin portal. In development, the API runs with `cargo run -p portal-admin` on port 9101.
const api = 'http://localhost:9101';

export default defineConfig({
  plugins: [react()],
  server: { port: 10101, proxy: { '/api': api, '/health': api } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Libraries change less often than the app: separate chunks stay cached across releases.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'mui', test: /node_modules[\\/](@mui|@emotion|@babel|stylis|@popperjs|react-transition-group)[\\/]/ },
            { name: 'charts', test: /node_modules[\\/](chart\.js|react-chartjs-2|@kurkle)[\\/]/ },
          ],
        },
      },
    },
  },
});
