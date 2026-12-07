/*
# Criação atômica de cobranças

A cobrança e suas parcelas são gravadas em uma única chamada de função para
evitar registros parciais caso alguma parcela seja inválida ou a conexão falhe.
A função valida a permissão e usa os mesmos checks das tabelas.
*/

CREATE OR REPLACE FUNCTION public.billing_create_charge(
  p_client_name text,
  p_client_document text,
  p_client_contact text,
  p_description text,
  p_notes text,
  p_priority text,
  p_installments jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_charge_id uuid;
  v_item jsonb;
  v_sequence integer := 0;
BEGIN
  IF NOT public.is_financeiro_or_admin() THEN
    RAISE EXCEPTION 'Sem permissão para criar cobranças.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_installments IS NULL
     OR jsonb_typeof(p_installments) <> 'array'
     OR jsonb_array_length(p_installments) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma parcela para a cobrança.'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.billing_charges (
    client_name,
    client_document,
    client_contact,
    description,
    notes,
    priority,
    created_by
  )
  VALUES (
    btrim(p_client_name),
    NULLIF(btrim(COALESCE(p_client_document, '')), ''),
    NULLIF(btrim(COALESCE(p_client_contact, '')), ''),
    btrim(p_description),
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    p_priority,
    auth.uid()
  )
  RETURNING id INTO v_charge_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_installments)
  LOOP
    v_sequence := v_sequence + 1;

    INSERT INTO public.billing_installments (
      charge_id,
      sequence,
      amount,
      due_date
    )
    VALUES (
      v_charge_id,
      v_sequence,
      (v_item->>'amount')::numeric,
      (v_item->>'due_date')::date
    );
  END LOOP;

  RETURN v_charge_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.billing_create_charge(text, text, text, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.billing_create_charge(text, text, text, text, text, text, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
