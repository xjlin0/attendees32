import { defineConfig, Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { existsSync, readdirSync } from 'fs';
import { resolve } from 'path';

// Plugin to eliminate DevExtreme's legacy 'unload' event listener in DataGrid stateStoring,
// replacing it with modern 'pagehide' to avoid Permissions-Policy violations.
function eliminateUnloadPlugin(): Plugin {
  return {
    name: 'eliminate-unload-plugin',
    transform(code: string, id: string) {
      if (id.includes('state_storing') || id.includes('m_state_storing_core')) {
        return {
          code: code.replace(/"unload"/g, '"pagehide"'),
          map: null,
        };
      }
    },
  };
}

// One entry per page: every attendees/frontend/<name>/main.ts becomes js/bundles/<name>.bundle.js.
const frontend = resolve(__dirname, 'attendees/frontend');
const input = Object.fromEntries(
  readdirSync(frontend, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(resolve(frontend, d.name, 'main.ts')))
    .map((d) => [d.name, resolve(frontend, d.name, 'main.ts')]),
);

export default defineConfig({
  // Relative, so fonts referenced from the CSS also resolve when the site lives under a path prefix.
  base: './',
  plugins: [vue(), eliminateUnloadPlugin()],
  resolve: {
    alias: {
      vue: 'vue/dist/vue.esm-bundler.js',
    },
  },
  server: {
    watch: {
      usePolling: true,
      interval: 1000,
    },
  },
  build: {
    outDir: resolve(__dirname, 'attendees/static'),
    emptyOutDir: false,
    // One stylesheet for every page, linked by base.html.
    cssCodeSplit: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input,
      output: {
        entryFileNames: 'js/bundles/[name].bundle.js',
        chunkFileNames: 'js/bundles/chunks/[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'css/bundles/app.bundle[extname]';
          }
          if (/\.(woff2?|ttf|eot)$/.test(assetInfo.name || '')) {
            return 'fonts/[name][extname]';
          }
          return 'assets/[name]-[hash][extname]';
        },
        // DevExtreme and Vue are downloaded once and cached across pages.
        manualChunks(id: string) {
          if (/node_modules\/(vue|@vue|devextreme|devextreme-vue|devexpress|inferno|@devextreme)/.test(id)) return 'vendor';
        },
        format: 'es',
      },
    },
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'production'),
  },
});
