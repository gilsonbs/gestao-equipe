DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.perfis
    WHERE user_id = '00000000-0000-0000-0000-0000000000f7'
      AND papel = 'assinante' AND push_habilitado
      AND telefone_login = '+5511999999999' AND codigo_login IS NULL) THEN
    RAISE EXCEPTION 'A 022 alterou uma conta anterior por telefone.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_inscricoes
    WHERE id = '60000000-0000-0000-0000-000000000007'
      AND user_id = '00000000-0000-0000-0000-0000000000f7') THEN
    RAISE EXCEPTION 'A 022 removeu uma inscrição existente.';
  END IF;
END $$;
-- Limpa somente os dados fictícios na base descartável.
DELETE FROM auth.users WHERE id = '00000000-0000-0000-0000-0000000000f7';
