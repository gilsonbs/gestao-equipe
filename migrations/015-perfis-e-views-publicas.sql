-- =============================================
-- Migration 015: papéis (gestor/operador), views públicas seguras,
-- troca de turno atômica e controle de versão do banco.
--
-- Execute após a 014, no SQL Editor do Supabase (cole tudo e clique em Run,
-- sem nenhum trecho selecionado).
--
-- É ADITIVA: pode ser aplicada ANTES do deploy do novo front. O site atual
-- continua funcionando, porque as políticas de leitura pública só são
-- removidas na 016. Todas as contas que já existem viram "gestor".
-- =============================================

BEGIN;

-- ---------------------------------------------
-- 0. Controle de versão
-- Cada migration a partir daqui registra a própria versão; o
-- diagnostico.sql lê esta tabela para dizer em que ponto o banco está.
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.controle_migracoes (
  versao text PRIMARY KEY,
  descricao text NOT NULL,
  aplicada_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.controle_migracoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Leitura equipe - controle_migracoes" ON public.controle_migracoes;
CREATE POLICY "Leitura equipe - controle_migracoes" ON public.controle_migracoes
  FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------
-- 1. Perfis e papéis
--   gestor   → faz tudo
--   operador → lança vendas, entregas e folgas; vê todo o resto
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.perfis (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  papel text NOT NULL DEFAULT 'operador' CHECK (papel IN ('gestor', 'operador')),
  nome text,
  created_at timestamptz DEFAULT now()
);

-- Quem já tem acesso hoje continua com acesso total.
INSERT INTO public.perfis (user_id, papel, nome)
SELECT u.id, 'gestor', u.email FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

-- Contas novas (criadas em Authentication → Users) entram como operador.
-- Para promover: UPDATE perfis SET papel = 'gestor' WHERE nome = 'email@...';
CREATE OR REPLACE FUNCTION public.criar_perfil_novo_usuario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.perfis (user_id, papel, nome)
  VALUES (NEW.id, 'operador', NEW.email)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_criar_perfil ON auth.users;
CREATE TRIGGER trg_criar_perfil
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.criar_perfil_novo_usuario();

-- SECURITY DEFINER: as funções leem perfis sem depender da RLS de perfis,
-- o que evitaria recursão quando as próprias políticas de perfis as usam.
CREATE OR REPLACE FUNCTION public.papel_atual()
RETURNS text
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT papel FROM public.perfis WHERE user_id = auth.uid() $$;

CREATE OR REPLACE FUNCTION public.eh_gestor()
RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT coalesce(public.papel_atual() = 'gestor', false) $$;

CREATE OR REPLACE FUNCTION public.eh_membro()
RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$ SELECT public.papel_atual() IS NOT NULL $$;

REVOKE ALL ON FUNCTION public.papel_atual(), public.eh_gestor(), public.eh_membro() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.papel_atual(), public.eh_gestor(), public.eh_membro() TO anon, authenticated;
REVOKE ALL ON FUNCTION public.criar_perfil_novo_usuario() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.perfis ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Perfil próprio" ON public.perfis;
DROP POLICY IF EXISTS "Gestor - perfis" ON public.perfis;
CREATE POLICY "Perfil próprio" ON public.perfis
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Gestor - perfis" ON public.perfis
  FOR ALL TO authenticated
  USING ((select public.eh_gestor()))
  WITH CHECK ((select public.eh_gestor()));

-- ---------------------------------------------
-- 2. Políticas de escrita por papel
-- Substituem as antigas "Admin - X", que liberavam qualquer sessão.
-- A leitura para a equipe logada passa a ser explícita (eh_membro), para
-- que a 016 possa tirar a leitura anônima sem deixar o admin cego.
-- ---------------------------------------------
DO $$
DECLARE
  t text;
  tabelas_gestor text[] := ARRAY[
    'funcionarios', 'metas', 'metas_loja', 'escalas', 'avisos', 'produtos_top',
    'reunioes', 'reunioes_topicos', 'modelos_turno', 'escala_turnos',
    'trocas_turno', 'historico_escala'
  ];
  tabelas_equipe text[] := ARRAY['vendas_funcionario', 'vendas_loja', 'entregas', 'folgas'];
BEGIN
  FOREACH t IN ARRAY tabelas_gestor || tabelas_equipe LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Admin - ' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Gestor - ' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Equipe - ' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Leitura equipe - ' || t, t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((select public.eh_membro()))',
      'Leitura equipe - ' || t, t);
  END LOOP;

  FOREACH t IN ARRAY tabelas_gestor LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated '
      'USING ((select public.eh_gestor())) WITH CHECK ((select public.eh_gestor()))',
      'Gestor - ' || t, t);
  END LOOP;

  FOREACH t IN ARRAY tabelas_equipe LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated '
      'USING ((select public.eh_membro())) WITH CHECK ((select public.eh_membro()))',
      'Equipe - ' || t, t);
  END LOOP;
END $$;

-- As funções de exportação checavam só "está logado". Agora exigem gestor.
CREATE OR REPLACE FUNCTION public.exigir_gestor()
RETURNS void
LANGUAGE plpgsql STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.eh_gestor() THEN
    RAISE EXCEPTION 'Apenas gestores podem fazer esta operação.' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.exigir_gestor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.exigir_gestor() TO authenticated;

-- ---------------------------------------------
-- 3. Views públicas (dashboard sem login)
--
-- security_invoker = off DE PROPÓSITO: a view roda com os direitos do dono
-- e por isso enxerga as tabelas mesmo quando a 016 fechar a leitura
-- anônima. Em troca, ela expõe SOMENTE as colunas listadas aqui — nada de
-- telefone, ano de nascimento, restrições, vendas ou metas.
-- ---------------------------------------------
CREATE OR REPLACE VIEW public.publico_funcionarios
WITH (security_invoker = off) AS
SELECT
  f.id,
  f.nome,
  f.cargo,
  f.ativo,
  extract(day   FROM f.data_nascimento)::int AS aniversario_dia,
  extract(month FROM f.data_nascimento)::int AS aniversario_mes
FROM public.funcionarios f;

CREATE OR REPLACE VIEW public.publico_folgas
WITH (security_invoker = off) AS
SELECT
  fo.id,
  fo.funcionario_id,
  f.nome,
  fo.data_inicio,
  fo.data_fim,
  fo.tipo,
  fo.observacao
FROM public.folgas fo
JOIN public.funcionarios f ON f.id = fo.funcionario_id;

-- Escala publicada da equipe. Faltas (absent) e turnos não publicados
-- ficam de fora: são assunto da gestão, não do mural.
CREATE OR REPLACE VIEW public.publico_escala
WITH (security_invoker = off) AS
SELECT
  e.data,
  e.funcionario_id,
  f.nome,
  f.cargo,
  m.nome        AS turno,
  m.hora_inicio,
  m.hora_fim,
  m.cor,
  m.eh_folga
FROM public.escala_turnos e
JOIN public.funcionarios f ON f.id = e.funcionario_id AND f.ativo
JOIN public.modelos_turno m ON m.id = e.modelo_turno_id
WHERE e.publicado AND e.status <> 'absent';

GRANT SELECT ON public.publico_funcionarios, public.publico_folgas, public.publico_escala
  TO anon, authenticated;

-- ---------------------------------------------
-- 4. Troca de turno atômica
-- Antes eram 3–4 updates soltos no navegador: se um falhasse no meio, a
-- escala ficava pela metade e a troca era marcada como aprovada mesmo
-- assim. Aqui tudo acontece numa transação, ou nada acontece.
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION public.aprovar_troca(p_troca uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_troca   public.trocas_turno%ROWTYPE;
  v_origem  public.escala_turnos%ROWTYPE;
  v_alvo    public.escala_turnos%ROWTYPE;
  v_folga   uuid;
  v_nome_a  text;
  v_nome_b  text;
BEGIN
  PERFORM public.exigir_gestor();

  SELECT * INTO v_troca FROM public.trocas_turno WHERE id = p_troca FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Troca não encontrada.';
  END IF;
  IF v_troca.status <> 'pending' THEN
    RAISE EXCEPTION 'Esta troca já foi respondida.';
  END IF;

  SELECT * INTO v_origem FROM public.escala_turnos WHERE id = v_troca.turno_origem_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O turno de origem não existe mais.';
  END IF;

  IF v_troca.turno_alvo_id IS NOT NULL THEN
    SELECT * INTO v_alvo FROM public.escala_turnos WHERE id = v_troca.turno_alvo_id FOR UPDATE;
  ELSE
    SELECT * INTO v_alvo FROM public.escala_turnos
    WHERE funcionario_id = v_troca.alvo_funcionario_id AND data = v_origem.data
    FOR UPDATE;
  END IF;

  IF v_alvo.id IS NOT NULL THEN
    -- Permuta: cada um fica com o turno do outro.
    SELECT id INTO v_folga FROM public.modelos_turno WHERE eh_folga AND ativo ORDER BY created_at LIMIT 1;
    UPDATE public.escala_turnos
      SET modelo_turno_id = v_origem.modelo_turno_id, status = 'swapped'
      WHERE id = v_alvo.id;
    UPDATE public.escala_turnos
      SET modelo_turno_id = coalesce(v_alvo.modelo_turno_id, v_folga), status = 'swapped'
      WHERE id = v_origem.id;
  ELSE
    -- O colega não tinha nada no dia: o turno passa para ele.
    UPDATE public.escala_turnos
      SET funcionario_id = v_troca.alvo_funcionario_id, status = 'swapped'
      WHERE id = v_origem.id;
  END IF;

  UPDATE public.trocas_turno
    SET status = 'approved', respondido_em = now()
    WHERE id = p_troca;

  SELECT nome INTO v_nome_a FROM public.funcionarios WHERE id = v_troca.solicitante_id;
  SELECT nome INTO v_nome_b FROM public.funcionarios WHERE id = v_troca.alvo_funcionario_id;
  INSERT INTO public.historico_escala (acao, descricao, funcionario_id, data_referencia)
  VALUES ('troca_aprovada',
    format('Troca aprovada entre %s e %s no dia %s',
      coalesce(v_nome_a, 'Colaborador A'), coalesce(v_nome_b, 'Colaborador B'),
      to_char(v_origem.data, 'DD/MM/YYYY')),
    v_troca.solicitante_id, v_origem.data);

  RETURN jsonb_build_object('ok', true, 'permuta', v_alvo.id IS NOT NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.rejeitar_troca(p_troca uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_troca public.trocas_turno%ROWTYPE;
BEGIN
  PERFORM public.exigir_gestor();
  SELECT * INTO v_troca FROM public.trocas_turno WHERE id = p_troca FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Troca não encontrada.'; END IF;
  IF v_troca.status <> 'pending' THEN RAISE EXCEPTION 'Esta troca já foi respondida.'; END IF;

  UPDATE public.trocas_turno SET status = 'rejected', respondido_em = now() WHERE id = p_troca;
  INSERT INTO public.historico_escala (acao, descricao, funcionario_id)
  VALUES ('troca_rejeitada', 'Solicitação de troca recusada pelo gestor.', v_troca.solicitante_id);
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.aprovar_troca(uuid), public.rejeitar_troca(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aprovar_troca(uuid), public.rejeitar_troca(uuid) TO authenticated;

-- A exportação para o calendário passa a exigir gestor (antes: qualquer login).
CREATE OR REPLACE FUNCTION public.exportar_escala_calendario(inicio date, fim date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  exportados integer;
  conflitos integer;
BEGIN
  PERFORM public.exigir_gestor();
  IF inicio IS NULL OR fim IS NULL OR fim <> inicio + 6 THEN
    RAISE EXCEPTION 'Selecione um período de sete dias.';
  END IF;

  -- Serializa exportações para evitar duplicação em cliques simultâneos.
  PERFORM pg_advisory_xact_lock(721012);

  -- Remove apenas a exportação anterior desta semana. Registros manuais
  -- e férias nunca são alterados. Em caso de erro, a transação é revertida.
  DELETE FROM public.folgas f
  WHERE f.escala_turno_id IS NOT NULL
    AND (f.data_inicio BETWEEN inicio AND fim OR EXISTS (
      SELECT 1 FROM public.escala_turnos e
      WHERE e.id = f.escala_turno_id AND e.data BETWEEN inicio AND fim
    ));

  SELECT count(*) INTO conflitos
  FROM public.escala_turnos e
  JOIN public.modelos_turno m ON m.id = e.modelo_turno_id
  JOIN public.funcionarios p ON p.id = e.funcionario_id AND p.ativo
  WHERE e.data BETWEEN inicio AND fim AND e.publicado AND e.status <> 'absent' AND coalesce(e.exibir_calendario, m.eh_folga)
    AND EXISTS (
      SELECT 1 FROM public.folgas f
      WHERE f.funcionario_id = e.funcionario_id
        AND f.escala_turno_id IS DISTINCT FROM e.id
        AND e.data BETWEEN f.data_inicio AND f.data_fim
    );

  INSERT INTO public.folgas
    (funcionario_id, data_inicio, data_fim, tipo, observacao, escala_turno_id)
  SELECT e.funcionario_id, e.data, e.data,
    CASE WHEN m.eh_folga THEN 'folga' ELSE 'horario' END,
    CASE WHEN m.eh_folga THEN NULL ELSE
      to_char(m.hora_inicio, 'HH24:MI') || ' às ' || to_char(m.hora_fim, 'HH24:MI') ||
      CASE WHEN m.hora_fim <= m.hora_inicio THEN ' (dia seguinte)' ELSE '' END
    END,
    e.id
  FROM public.escala_turnos e
  JOIN public.modelos_turno m ON m.id = e.modelo_turno_id
  JOIN public.funcionarios p ON p.id = e.funcionario_id AND p.ativo
  WHERE e.data BETWEEN inicio AND fim AND e.publicado AND e.status <> 'absent' AND coalesce(e.exibir_calendario, m.eh_folga)
    AND NOT EXISTS (
      SELECT 1 FROM public.folgas f
      WHERE f.funcionario_id = e.funcionario_id
        AND f.escala_turno_id IS DISTINCT FROM e.id
        AND e.data BETWEEN f.data_inicio AND f.data_fim
    )
  ON CONFLICT (escala_turno_id) DO UPDATE SET
    funcionario_id = EXCLUDED.funcionario_id,
    data_inicio = EXCLUDED.data_inicio, data_fim = EXCLUDED.data_fim,
    tipo = EXCLUDED.tipo, observacao = EXCLUDED.observacao;
  GET DIAGNOSTICS exportados = ROW_COUNT;

  INSERT INTO public.historico_escala (acao, descricao, data_referencia)
  VALUES ('exportacao_calendario',
    format('Calendário: %s registros exportados de %s a %s; %s conflitos preservados.',
      exportados, inicio, fim, conflitos), inicio);
  RETURN jsonb_build_object('exportados', exportados, 'conflitos', conflitos);
END;
$$;


REVOKE ALL ON FUNCTION public.exportar_escala_calendario(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.exportar_escala_calendario(date, date) TO authenticated;

-- ---------------------------------------------
-- 4b. Configurações (pesos do ranking etc.)
-- Leitura para a equipe logada; só o gestor altera.
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.configuracoes (
  chave text PRIMARY KEY,
  valor jsonb NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.configuracoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Leitura equipe - configuracoes" ON public.configuracoes;
DROP POLICY IF EXISTS "Gestor - configuracoes" ON public.configuracoes;
CREATE POLICY "Leitura equipe - configuracoes" ON public.configuracoes
  FOR SELECT TO authenticated USING ((select public.eh_membro()));
CREATE POLICY "Gestor - configuracoes" ON public.configuracoes
  FOR ALL TO authenticated
  USING ((select public.eh_gestor()))
  WITH CHECK ((select public.eh_gestor()));

INSERT INTO public.configuracoes (chave, valor)
VALUES ('ranking_pesos', '{"meta": 10, "atendimento": 1.5, "reaisPorPonto": 500}')
ON CONFLICT (chave) DO NOTHING;

-- ---------------------------------------------
-- 5. Índices para as consultas mais comuns
-- ---------------------------------------------
CREATE INDEX IF NOT EXISTS idx_folgas_periodo        ON public.folgas(data_inicio, data_fim);
CREATE INDEX IF NOT EXISTS idx_folgas_funcionario    ON public.folgas(funcionario_id);
CREATE INDEX IF NOT EXISTS idx_vendas_loja_data      ON public.vendas_loja(data_venda);
CREATE INDEX IF NOT EXISTS idx_produtos_top_periodo  ON public.produtos_top(ano, mes);
CREATE INDEX IF NOT EXISTS idx_produtos_top_codigo      ON public.produtos_top(codigo_produto);
CREATE INDEX IF NOT EXISTS idx_produtos_top_laboratorio ON public.produtos_top(laboratorio);

INSERT INTO public.controle_migracoes (versao, descricao)
VALUES ('015', 'Perfis gestor/operador, views públicas, troca de turno atômica')
ON CONFLICT (versao) DO NOTHING;

COMMIT;
