-- 020: opt-in Web Push para gestores e operadores, sempre por inscrição própria.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.controle_migracoes WHERE versao = '019') THEN
    RAISE EXCEPTION 'Aplique a migration 019 antes da 020.';
  END IF;
END $$;

DROP POLICY IF EXISTS push_inscricoes_proprias ON public.push_inscricoes;
CREATE POLICY push_inscricoes_proprias ON public.push_inscricoes
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.eh_membro()))
  WITH CHECK (user_id = (select auth.uid()) AND (select public.eh_membro()));

DROP POLICY IF EXISTS push_entregas_proprias ON public.push_entregas;
CREATE POLICY push_entregas_proprias ON public.push_entregas
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.eh_membro()));

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('020', 'Opt-in Web Push individual para gestores e operadores')
ON CONFLICT (versao) DO NOTHING;
COMMIT;
