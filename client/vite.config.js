import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    fs: {
      // repo-root shared/ (Zod schemas) ကို client dev server မှ ဖတ်ခွင့်ပြုရန်
      allow: ['.', fileURLToPath(new URL('../shared', import.meta.url))],
    },
    proxy: {
      '/api': 'http://localhost:3001',
      '/uploads': 'http://localhost:3001',
      // 🗺 QGIS အကွက် data — Admin မှ တင်ထားသည့် (DB) layer များကို dev တွင်ပါ တူတူ မြင်ရန်
      '/plots': 'http://localhost:3001',
      '/robots.txt': 'http://localhost:3001',
      '/sitemap.xml': 'http://localhost:3001',
      '/favicon.ico': 'http://localhost:3001',
    },
  },
  build: {
    // vendor library များကို သီးခြား chunk ခွဲ — browser cache အလုပ်လုပ်၍
    // စာမျက်နှာတစ်ခုဖွင့်တိုင်း library အကုန်ပြန်ဆွဲစရာမလို (lazy route နှင့် တွဲဖက်)
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('/leaflet') || id.includes('\\leaflet')) return 'leaflet';
            if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor')) return 'charts';
            if (id.includes('react-router')) return 'router';
            if (id.includes('react') || id.includes('scheduler')) return 'react';
            return 'vendor';
          }
        },
      },
    },
  },
});
