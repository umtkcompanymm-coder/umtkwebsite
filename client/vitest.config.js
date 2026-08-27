import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{js,jsx}'],
    setupFiles: ['./vitest.setup.js'],
    // localStorage / cookies အတွက် jsdom ကို real origin ပေးသည်
    environmentOptions: {
      jsdom: { url: 'http://localhost/' },
    },
  },
});
