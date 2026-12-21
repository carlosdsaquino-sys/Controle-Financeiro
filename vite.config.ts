import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

const TEST_PROJECT_REF = 'sqiexylunrsscazkkhsj';
const PRODUCTION_PROJECT_REF = 'eyokuraarryjxjunqqmx';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');

  if (mode === 'development') {
    const url = env.VITE_SUPABASE_URL ?? '';
    const key = env.VITE_SUPABASE_ANON_KEY ?? '';
    const ref = env.VITE_EXPECTED_SUPABASE_PROJECT_REF ?? '';

    if (
      ref !== TEST_PROJECT_REF ||
      url !== `https://${TEST_PROJECT_REF}.supabase.co` ||
      url.includes(PRODUCTION_PROJECT_REF) ||
      key.includes(PRODUCTION_PROJECT_REF) ||
      !key ||
      key.startsWith('PREENCHER_')
    ) {
      throw new Error(
        'DEV bloqueado: npm run dev so pode usar o projeto de testes sqiexylunrsscazkkhsj. Verifique .env.development.local.',
      );
    }
  }

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
  };
});
