-- =============================================
-- Migration 017: painel de ocorrências, transferências, notas de devolução
-- e comunicações.
--
-- Execute após a 016, no SQL Editor do Supabase (cole tudo e clique em Run,
-- sem nenhum trecho selecionado). É aditiva: só cria objetos novos.
--
-- Permissões:
--   gestor   → vê, registra e altera tudo
--   operador → registra (menos orientação/advertência), vê só o que ele
--              mesmo registrou e muda o andamento de transferência, nota de
--              devolução e comunicação
--   anônimo  → nada
--   ninguém apaga registros pelo site
-- =============================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.controle_migracoes WHERE versao = '015') THEN
    RAISE EXCEPTION 'Aplique a migration 015 antes da 017.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.ocorrencias (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN (
    'falta', 'atraso', 'saida_antecipada', 'indisponivel', 'orientacao', 'elogio',
    'problema', 'transferencia', 'devolucao', 'comunicacao', 'outro')),
  situacao text NOT NULL DEFAULT 'aberta'
    CHECK (situacao IN ('aberta', 'andamento', 'feito', 'devolvida')),
  funcionario_id uuid REFERENCES public.funcionarios(id) ON DELETE SET NULL,
  data date NOT NULL,
  horario time,
  descricao text CHECK (char_length(descricao) <= 500),
  providencia text CHECK (char_length(providencia) <= 500),
  loja_origem text,
  loja_destino text,
  -- nº do documento da transferência ou da nota de devolução
  documento text,
  fornecedor text,
  valor numeric(12,2) CHECK (valor >= 0),
  contato text,
  meio text,
  -- produtos transferidos: [{"produto": "...", "quantidade": 2}]
  itens jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(itens) = 'array'),
  -- preenchidos pelo trigger abaixo; o que o navegador mandar é ignorado
  criado_por uuid,
  criado_por_nome text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  -- LGPD: indisponibilidade é só o fato, sem nenhum texto de motivo
  CONSTRAINT ocorrencias_indisponivel_sem_texto CHECK (
    tipo <> 'indisponivel' OR (
      descricao IS NULL AND providencia IS NULL AND contato IS NULL AND meio IS NULL
      AND documento IS NULL AND fornecedor IS NULL AND loja_origem IS NULL
      AND loja_destino IS NULL AND itens = '[]'::jsonb))
);

CREATE OR REPLACE FUNCTION public.ocorrencias_proteger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.criado_por := auth.uid();
    NEW.criado_por_nome := (SELECT nome FROM public.perfis WHERE user_id = auth.uid());
    NEW.criado_em := now();
  ELSE
    NEW.criado_por := OLD.criado_por;
    NEW.criado_por_nome := OLD.criado_por_nome;
    NEW.criado_em := OLD.criado_em;
    -- A RLS escolhe QUAIS linhas o operador altera; aqui, quais colunas.
    IF auth.uid() IS NOT NULL AND NOT public.eh_gestor()
       AND (to_jsonb(NEW) - ARRAY['situacao', 'providencia', 'atualizado_em'])
           IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['situacao', 'providencia', 'atualizado_em'])
    THEN
      RAISE EXCEPTION 'Operador só altera a situação e a providência.' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ocorrencias_proteger ON public.ocorrencias;
CREATE TRIGGER trg_ocorrencias_proteger
  BEFORE INSERT OR UPDATE ON public.ocorrencias
  FOR EACH ROW EXECUTE FUNCTION public.ocorrencias_proteger();

ALTER TABLE public.ocorrencias ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ocorrencias FROM anon;
REVOKE DELETE, TRUNCATE ON public.ocorrencias FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.ocorrencias TO authenticated;

DROP POLICY IF EXISTS "Leitura - ocorrencias" ON public.ocorrencias;
CREATE POLICY "Leitura - ocorrencias" ON public.ocorrencias
  FOR SELECT TO authenticated
  USING (
    (select public.eh_gestor())
    OR ((select public.eh_membro()) AND criado_por = (select auth.uid()) AND tipo <> 'orientacao')
  );

DROP POLICY IF EXISTS "Registro - ocorrencias" ON public.ocorrencias;
CREATE POLICY "Registro - ocorrencias" ON public.ocorrencias
  FOR INSERT TO authenticated
  WITH CHECK (
    (select public.eh_gestor())
    OR ((select public.eh_membro()) AND criado_por = (select auth.uid()) AND tipo <> 'orientacao')
  );

DROP POLICY IF EXISTS "Alteração - ocorrencias" ON public.ocorrencias;
CREATE POLICY "Alteração - ocorrencias" ON public.ocorrencias
  FOR UPDATE TO authenticated
  USING (
    (select public.eh_gestor())
    OR ((select public.eh_membro()) AND criado_por = (select auth.uid())
        AND tipo IN ('transferencia', 'devolucao', 'comunicacao'))
  )
  WITH CHECK (
    (select public.eh_gestor())
    OR ((select public.eh_membro()) AND criado_por = (select auth.uid())
        AND tipo IN ('transferencia', 'devolucao', 'comunicacao'))
  );

CREATE INDEX IF NOT EXISTS idx_ocorrencias_data        ON public.ocorrencias(data DESC);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_funcionario ON public.ocorrencias(funcionario_id);

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('017', 'Ocorrências, transferências, notas de devolução e comunicações')
ON CONFLICT (versao) DO NOTHING;

COMMIT;
