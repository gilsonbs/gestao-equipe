-- 022: identificador numérico para contas restritas, sem depender de Phone Auth.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.controle_migracoes WHERE versao = '021') THEN
    RAISE EXCEPTION 'Aplique a migration 021 antes da 022.';
  END IF;
END $$;

-- Mantém telefone_login e as contas anteriores; só acrescenta o novo identificador.
ALTER TABLE public.perfis ADD COLUMN IF NOT EXISTS codigo_login text UNIQUE;
ALTER TABLE public.perfis DROP CONSTRAINT IF EXISTS perfis_codigo_login_check;
ALTER TABLE public.perfis ADD CONSTRAINT perfis_codigo_login_check
  CHECK (codigo_login IS NULL OR codigo_login ~ '^[0-9]{4,12}$');

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('022', 'Identificador numerico para contas restritas de Web Push')
ON CONFLICT (versao) DO NOTHING;
COMMIT;
