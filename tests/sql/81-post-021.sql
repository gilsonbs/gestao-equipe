DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.perfis
    WHERE user_id = '00000000-0000-0000-0000-0000000000e5'
      AND papel = 'gestor' AND push_habilitado) THEN
    RAISE EXCEPTION 'A 021 alterou o papel ou bloqueou o gestor existente.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perfis
    WHERE user_id = '00000000-0000-0000-0000-0000000000f6'
      AND papel = 'operador' AND push_habilitado) THEN
    RAISE EXCEPTION 'A 021 alterou o papel ou bloqueou o operador existente.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_inscricoes
    WHERE id = '60000000-0000-0000-0000-000000000006'
      AND user_id = '00000000-0000-0000-0000-0000000000f6') THEN
    RAISE EXCEPTION 'A 021 removeu uma inscrição existente.';
  END IF;
END $$;
-- Limpa apenas os dados fictícios antes da suíte geral no banco descartável.
DELETE FROM auth.users WHERE id IN (
  '00000000-0000-0000-0000-0000000000e5',
  '00000000-0000-0000-0000-0000000000f6');
