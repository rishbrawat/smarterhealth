import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const VENDOR_REACT_PKGS = [
  '/node_modules/react/',
  '/node_modules/react-dom/',
  '/node_modules/scheduler/',
  '/node_modules/react-router/',
  '/node_modules/react-router-dom/',
];

const VENDOR_FORMS_PKGS = [
  '/node_modules/react-hook-form/',
  '/node_modules/@hookform/resolvers/',
  '/node_modules/yup/',
  '/node_modules/property-expr/',
  '/node_modules/tiny-case/',
  '/node_modules/toposort/',
];

const VENDOR_ICONS_PKGS = ['/node_modules/lucide-react/', '/node_modules/sonner/'];

const VENDOR_PDF_PKGS = [
  '/node_modules/jspdf/',
  '/node_modules/fflate/',
  '/node_modules/fast-png/',
  '/node_modules/iobuffer/',
  '/node_modules/pako/',
  '/node_modules/@babel/runtime/',
];

// Optional jspdf dependencies (html/svg rendering) — never used by our text/vector PDF exporters,
// so keep them isolated in a single lazy chunk out of initial preload and main PDF chunk.
const VENDOR_PDF_EXTRAS_PKGS = [
  '/node_modules/html2canvas/',
  '/node_modules/dompurify/',
  '/node_modules/canvg/',
  '/node_modules/core-js/',
  '/node_modules/raf/',
  '/node_modules/rgbcolor/',
  '/node_modules/stackblur-canvas/',
  '/node_modules/svg-pathdata/',
  '/node_modules/performance-now/',
];

const VENDOR_XLSX_PKGS = [
  '/node_modules/xlsx/',
  '/node_modules/adler-32/',
  '/node_modules/cfb/',
  '/node_modules/codepage/',
  '/node_modules/crc-32/',
  '/node_modules/ssf/',
  '/node_modules/wmf/',
  '/node_modules/word/',
  '/node_modules/frac/',
];

const VENDOR_PPTX_PKGS = ['/node_modules/pptxgenjs/', '/node_modules/jszip/', '/node_modules/image-size/'];

function matchesAny(id: string, patterns: string[]): boolean {
  return patterns.some((pkg) => id.includes(pkg));
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');

          // Keep Vite's preload helper inside the always-loaded vendor-react chunk so Rollup
          // never hoists it into a lazy export chunk (which would force initial preloading).
          if (normalized.includes('vite/preload-helper') || normalized.includes('commonjsHelpers')) {
            return 'vendor-react';
          }

          if (!normalized.includes('/node_modules/')) return undefined;
          if (matchesAny(normalized, VENDOR_REACT_PKGS)) return 'vendor-react';
          if (matchesAny(normalized, VENDOR_FORMS_PKGS)) return 'vendor-forms';
          if (matchesAny(normalized, VENDOR_ICONS_PKGS)) return 'vendor-icons';
          if (matchesAny(normalized, VENDOR_PDF_EXTRAS_PKGS)) return 'vendor-export-pdf-extras';
          if (matchesAny(normalized, VENDOR_PDF_PKGS)) return 'vendor-export-pdf';
          if (matchesAny(normalized, VENDOR_XLSX_PKGS)) return 'vendor-export-xlsx';
          if (matchesAny(normalized, VENDOR_PPTX_PKGS)) return 'vendor-export-pptx';
          return undefined;
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:14503',
        changeOrigin: true,
      },
    },
  },
});
