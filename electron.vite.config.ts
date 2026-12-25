import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    // electron-vite leaves the packages of the app out of the main process. The app for download
    // has no node_modules to find one in, so these are built in, with all that they need.
    build: { externalizeDeps: { exclude: ['imapflow', 'nodemailer'] } },
  },
  preload: {},
  renderer: {
    plugins: [react()],
  },
});
