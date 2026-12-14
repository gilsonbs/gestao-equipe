-- =============================================
-- Migration 016: fecha a leitura anônima de dados pessoais e de vendas.
--
-- Execute SOMENTE DEPOIS que o novo front estiver publicado (merge do PR
-- e deploy concluído). O front antigo lê estas tabelas sem login; se esta
-- migration rodar antes, o dashboard antigo fica vazio até o deploy.
--
-- Depois dela, sem login só se enxerga: avisos, escalas (descrição),
-- entregas, top produtos, reuniões e as views publico_* (nome, cargo,
-- dia/mês do aniversário, folgas e escala publicada).
-- =============================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.controle_migracoes WHERE versao = '015') THEN
    RAISE EXCEPTION 'Aplique a migration 015 antes da 016.';
  END IF;
END $$;

DROP POLICY IF EXISTS "Leitura pública - funcionarios"       ON public.funcionarios;
DROP POLICY IF EXISTS "Leitura pública - metas"              ON public.metas;
DROP POLICY IF EXISTS "Leitura pública - vendas_funcionario" ON public.vendas_funcionario;
DROP POLICY IF EXISTS "Leitura pública - metas_loja"         ON public.metas_loja;
DROP POLICY IF EXISTS "Leitura pública - vendas_loja"        ON public.vendas_loja;
DROP POLICY IF EXISTS "Leitura pública - folgas"             ON public.folgas;

-- As views de desempenho são security_invoker: para o anônimo elas já
-- voltariam vazias, mas tirar o GRANT deixa a intenção explícita.
REVOKE SELECT ON public.desempenho_mensal FROM anon;
REVOKE SELECT ON public.desempenho_loja   FROM anon;

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('016', 'Leitura anônima restrita às views publico_*')
ON CONFLICT (versao) DO NOTHING;

COMMIT;
