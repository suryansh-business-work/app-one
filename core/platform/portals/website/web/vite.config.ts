import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Website portal. In development, the API runs with `cargo run -p portal-website` on port 9107.
const api = 'http://localhost:9107';

export default defineConfig({
  plugins: [react()],
  server: { port: 10107, proxy: { '/api': api, '/health': api, '/media': api } },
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
