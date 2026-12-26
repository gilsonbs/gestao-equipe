-- 021: contas criadas pelo gestor para acesso ao dashboard e Web Push.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.controle_migracoes WHERE versao = '020') THEN
    RAISE EXCEPTION 'Aplique a migration 020 antes da 021.';
  END IF;
END $$;

ALTER TABLE public.perfis DROP CONSTRAINT IF EXISTS perfis_papel_check;
ALTER TABLE public.perfis ADD CONSTRAINT perfis_papel_check
  CHECK (papel IN ('gestor', 'operador', 'assinante'));
ALTER TABLE public.perfis ALTER COLUMN papel SET DEFAULT 'assinante';
ALTER TABLE public.perfis ADD COLUMN IF NOT EXISTS funcionario_id uuid UNIQUE
  REFERENCES public.funcionarios(id) ON DELETE SET NULL;
ALTER TABLE public.perfis ADD COLUMN IF NOT EXISTS telefone_login text UNIQUE;
ALTER TABLE public.perfis DROP CONSTRAINT IF EXISTS perfis_telefone_login_check;
ALTER TABLE public.perfis ADD CONSTRAINT perfis_telefone_login_check
  CHECK (telefone_login IS NULL OR telefone_login ~ '^\+55[1-9][0-9]9[0-9]{8}$');
-- Na primeira aplicação, mantém habilitadas as contas que já podiam se inscrever.
ALTER TABLE public.perfis ADD COLUMN IF NOT EXISTS push_habilitado boolean NOT NULL DEFAULT true;
ALTER TABLE public.perfis ALTER COLUMN push_habilitado SET DEFAULT false;

-- Novos usuários nunca recebem funções de operador por acidente.
CREATE OR REPLACE FUNCTION public.criar_perfil_novo_usuario()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.perfis (user_id, papel, nome)
  VALUES (NEW.id, 'assinante', coalesce(NEW.phone, NEW.email))
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Uma conta de assinante não é membro da equipe administrativa.
CREATE OR REPLACE FUNCTION public.eh_membro()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT coalesce(public.papel_atual() IN ('gestor', 'operador'), false)
$$;
DROP POLICY IF EXISTS "Leitura equipe - controle_migracoes" ON public.controle_migracoes;
CREATE POLICY "Leitura equipe - controle_migracoes" ON public.controle_migracoes
  FOR SELECT TO authenticated USING ((select public.eh_membro()));

CREATE OR REPLACE FUNCTION public.tem_conta_push()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.perfis
    WHERE user_id = auth.uid() AND papel IN ('gestor', 'operador', 'assinante'))
$$;
CREATE OR REPLACE FUNCTION public.pode_inscrever_push()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.perfis p
    WHERE p.user_id = auth.uid() AND p.papel IN ('gestor', 'operador', 'assinante')
      AND p.push_habilitado AND (p.papel <> 'assinante' OR EXISTS (
        SELECT 1 FROM public.funcionarios f WHERE f.id = p.funcionario_id AND f.ativo)))
$$;
REVOKE ALL ON FUNCTION public.tem_conta_push(), public.pode_inscrever_push() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tem_conta_push(), public.pode_inscrever_push() TO authenticated;

DROP POLICY IF EXISTS push_inscricoes_proprias ON public.push_inscricoes;
DROP POLICY IF EXISTS push_inscricoes_ler ON public.push_inscricoes;
DROP POLICY IF EXISTS push_inscricoes_criar ON public.push_inscricoes;
DROP POLICY IF EXISTS push_inscricoes_remover ON public.push_inscricoes;
CREATE POLICY push_inscricoes_ler ON public.push_inscricoes FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.tem_conta_push()));
CREATE POLICY push_inscricoes_criar ON public.push_inscricoes FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND (select public.pode_inscrever_push()));
CREATE POLICY push_inscricoes_remover ON public.push_inscricoes FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.tem_conta_push()));
DROP POLICY IF EXISTS push_entregas_proprias ON public.push_entregas;
CREATE POLICY push_entregas_proprias ON public.push_entregas FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.tem_conta_push()));

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('021', 'Acesso restrito por celular e controle de recebimento Web Push')
ON CONFLICT (versao) DO NOTHING;
COMMIT;
