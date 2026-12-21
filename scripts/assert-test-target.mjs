import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const expected = 'sqiexylunrsscazkkhsj';
const forbidden = 'eyokuraarryjxjunqqmx';
const envPath = resolve(process.cwd(), '.env.development.local');
let env = '';

try {
  env = readFileSync(envPath, 'utf8');
} catch {
  console.error(`.env.development.local nao encontrado em ${envPath}`);
  process.exit(1);
}

const values = new Map();
for (const line of env.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const index = trimmed.indexOf('=');
  if (index === -1) continue;
  values.set(trimmed.slice(0, index), trimmed.slice(index + 1));
}

const url = values.get('VITE_SUPABASE_URL') ?? '';
const key = values.get('VITE_SUPABASE_ANON_KEY') ?? '';
const ref = values.get('VITE_EXPECTED_SUPABASE_PROJECT_REF') ?? '';

if (env.includes(forbidden) || url.includes(forbidden) || key.includes(forbidden)) {
  console.error('ABORTADO: credenciais ou URL de producao detectadas no ambiente de desenvolvimento.');
  process.exit(1);
}

if (ref !== expected) {
  console.error(`ABORTADO: project-ref esperado ${expected}, encontrado ${ref || '<vazio>'}.`);
  process.exit(1);
}

if (url !== `https://${expected}.supabase.co`) {
  console.error(`ABORTADO: URL inesperada: ${url || '<vazia>'}.`);
  process.exit(1);
}

if (!key || key.startsWith('PREENCHER_') || key.includes('<')) {
  console.error('ABORTADO: publishable key de testes nao foi fornecida.');
  process.exit(1);
}

console.log(`OK: destino confirmado ${expected}`);
