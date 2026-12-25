-- 018: infraestrutura de teste Web Push, somente gestores autenticados.
-- Inscrições e histórico são privados; apenas o backend escreve entregas.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.controle_migracoes WHERE versao = '017') THEN
    RAISE EXCEPTION 'Aplique a migration 017 antes da 018.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.push_inscricoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  endpoint text NOT NULL UNIQUE CHECK (char_length(endpoint) BETWEEN 10 AND 4096 AND endpoint LIKE 'https://%'),
  p256dh text NOT NULL CHECK (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_secret text NOT NULL CHECK (auth_secret ~ '^[A-Za-z0-9_-]{22}$'),
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_inscricoes_user ON public.push_inscricoes(user_id);
ALTER TABLE public.push_inscricoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_inscricoes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.push_inscricoes TO authenticated;
GRANT ALL ON public.push_inscricoes TO service_role;
DROP POLICY IF EXISTS push_inscricoes_proprias ON public.push_inscricoes;
CREATE POLICY push_inscricoes_proprias ON public.push_inscricoes
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.eh_gestor()))
  WITH CHECK (user_id = (select auth.uid()) AND (select public.eh_gestor()));

CREATE TABLE IF NOT EXISTS public.push_entregas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  inscricao_id uuid REFERENCES public.push_inscricoes(id) ON DELETE SET NULL,
  titulo text NOT NULL CHECK (char_length(titulo) BETWEEN 1 AND 120),
  estado text NOT NULL CHECK (estado IN ('aceito', 'falhou', 'expirado')),
  http_status integer CHECK (http_status BETWEEN 100 AND 599),
  criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.push_entregas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_entregas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.push_entregas TO authenticated;
GRANT ALL ON public.push_entregas TO service_role;
DROP POLICY IF EXISTS push_entregas_proprias ON public.push_entregas;
CREATE POLICY push_entregas_proprias ON public.push_entregas
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.eh_gestor()));
CREATE INDEX IF NOT EXISTS idx_push_entregas_user_data ON public.push_entregas(user_id, criado_em DESC);

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('018', 'Infraestrutura privada de teste Web Push')
ON CONFLICT (versao) DO NOTHING;
COMMIT;
