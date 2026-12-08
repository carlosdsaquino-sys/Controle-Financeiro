/*
# Módulo Financeiro — reforço de integridade numérica

1. O PostgreSQL aceita `NaN` no tipo NUMERIC, e `NaN = NaN` é verdadeiro.
   Sem uma restrição explícita, um RPC privilegiado poderia gravar valores
   monetários que não são números reais e a validação da soma não rejeitaria.
2. Esta migration é aditiva: cria apenas constraints novas, não remove dados,
   não altera migrations anteriores e não muda nenhuma permissão.
3. Valores finitos continuam armazenados como NUMERIC(14,2). Negativos,
   zero onde não são permitidos e `Infinity` continuam rejeitados pelas
   constraints e validações existentes.
*/

ALTER TABLE public.financial_accounts
  ADD CONSTRAINT financial_accounts_total_not_nan
  CHECK (total_amount <> 'NaN'::numeric);

ALTER TABLE public.financial_installments
  ADD CONSTRAINT financial_installments_amount_not_nan
  CHECK (amount <> 'NaN'::numeric),
  ADD CONSTRAINT financial_installments_paid_not_nan
  CHECK (paid_amount <> 'NaN'::numeric);

ALTER TABLE public.financial_payments
  ADD CONSTRAINT financial_payments_amount_not_nan
  CHECK (amount <> 'NaN'::numeric);
