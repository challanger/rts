import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173 },
  build: {
    // Phaser is large; silence the chunk warning rather than splitting for now.
    chunkSizeWarningLimit: 2000,
  },
});
