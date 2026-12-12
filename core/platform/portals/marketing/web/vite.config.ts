import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Marketing portal. In development, the API runs with `cargo run -p portal-marketing` on port 9106.
const api = 'http://localhost:9106';

export default defineConfig({
  plugins: [react()],
  server: { port: 10106, proxy: { '/api': api, '/health': api } },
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
