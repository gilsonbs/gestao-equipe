-- =============================================
-- Schema: Gestão de Equipe — estado ATUAL completo (equivale às
-- migrations 001 a 021 aplicadas em sequência).
--
-- Execute no Supabase SQL Editor apenas em um banco NOVO.
--
-- ATENÇÃO: se o banco já existe, NÃO rode este arquivo — ele não migra
-- dados. Rode só as migrations que faltam (veja migrations/README.md e
-- migrations/diagnostico.sql para descobrir em que versão você está).
--
-- Testado automaticamente no CI (tests/sql/rodar.sh), junto com os testes
-- de permissão por papel.
-- =============================================

-- Funcionários
CREATE TABLE IF NOT EXISTS funcionarios (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nome text NOT NULL,
  cargo text,
  contato text,
  data_nascimento date,
  carga_horaria_semanal integer NOT NULL DEFAULT 44,
  limite_diario integer NOT NULL DEFAULT 8,
  dias_indisponiveis integer[] NOT NULL DEFAULT '{}',
  observacoes_restricao text,
  ativo boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- Metas mensais por funcionário (apenas o valor pactuado)
CREATE TABLE IF NOT EXISTS metas (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  funcionario_id uuid NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  ano integer NOT NULL CHECK (ano >= 2020),
  valor_meta numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  UNIQUE(funcionario_id, mes, ano)
);

-- Vendas realizadas por funcionário (independente de haver meta)
CREATE TABLE IF NOT EXISTS vendas_funcionario (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  funcionario_id uuid NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  ano integer NOT NULL CHECK (ano >= 2020),
  valor numeric(12,2) NOT NULL DEFAULT 0,
  num_atendimentos integer,
  created_at timestamptz DEFAULT now(),
  UNIQUE(funcionario_id, mes, ano)
);

-- Meta mensal de faturamento da loja
CREATE TABLE IF NOT EXISTS metas_loja (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  ano integer NOT NULL CHECK (ano >= 2020),
  valor_meta numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  UNIQUE(mes, ano)
);

-- Vendas totais da loja
CREATE TABLE IF NOT EXISTS vendas_loja (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  ano integer NOT NULL CHECK (ano >= 2020),
  valor_total numeric(12,2) NOT NULL DEFAULT 0,
  num_atendimentos integer,
  data_venda date,
  created_at timestamptz DEFAULT now()
);

-- Folgas e Férias
CREATE TABLE IF NOT EXISTS folgas (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  funcionario_id uuid NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  data_inicio date NOT NULL,
  data_fim date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('folga', 'ferias', 'horario')),
  observacao text,
  created_at timestamptz DEFAULT now(),
  -- Preenchido quando a folga veio da exportação do ShiftHub
  -- (FK adicionada abaixo, depois que escala_turnos existir).
  escala_turno_id uuid,
  CONSTRAINT data_valida CHECK (data_fim >= data_inicio)
);

-- Top Produtos
CREATE TABLE IF NOT EXISTS produtos_top (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  codigo_produto bigint,
  nome text NOT NULL,
  substancia text,
  categoria text,
  laboratorio text,
  preco_custo numeric(10,2),
  preco_venda numeric(10,2),
  quantidade integer,
  mes integer CHECK (mes BETWEEN 1 AND 12),
  ano integer CHECK (ano >= 2020),
  created_at timestamptz DEFAULT now()
);

-- Escalas de trabalho praticadas na loja
CREATE TABLE IF NOT EXISTS escalas (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nome text NOT NULL,
  descricao text,
  dias_semana integer[] NOT NULL DEFAULT '{}',
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- Quantidade de entregas a domicílio por mês
CREATE TABLE IF NOT EXISTS entregas (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  ano integer NOT NULL CHECK (ano >= 2020),
  quantidade integer NOT NULL DEFAULT 0 CHECK (quantidade >= 0),
  created_at timestamptz DEFAULT now(),
  UNIQUE(mes, ano)
);

-- Avisos para a equipe, exibidos no dashboard
CREATE TABLE IF NOT EXISTS avisos (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  titulo text NOT NULL,
  mensagem text NOT NULL,
  tipo text NOT NULL DEFAULT 'info' CHECK (tipo IN ('info', 'atencao', 'urgente')),
  fixado boolean NOT NULL DEFAULT false,
  -- NULL = sem validade, o aviso fica ativo até ser removido
  data_expiracao date,
  created_at timestamptz DEFAULT now()
);

-- Reuniões da equipe com tópicos de pauta
CREATE TABLE IF NOT EXISTS reunioes (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  titulo text NOT NULL,
  data date NOT NULL,
  descricao text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reunioes_topicos (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  reuniao_id uuid NOT NULL REFERENCES reunioes(id) ON DELETE CASCADE,
  ordem integer NOT NULL DEFAULT 0,
  texto text NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- =============================================
-- ShiftHub: Gestão de Turnos, Matriz Semanal, Trocas e Auditoria
-- =============================================

CREATE TABLE IF NOT EXISTS modelos_turno (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nome text NOT NULL,
  hora_inicio time NOT NULL DEFAULT '07:00',
  hora_fim time NOT NULL DEFAULT '15:00',
  cor text NOT NULL DEFAULT '#0284c7',
  eh_folga boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

INSERT INTO modelos_turno (nome, hora_inicio, hora_fim, cor, eh_folga)
SELECT * FROM (VALUES
  ('Manhã',        '07:00'::time, '15:00'::time, '#0284c7', false),
  ('Tarde',        '15:00'::time, '23:00'::time, '#d97706', false),
  ('Farmacêutica', '08:00'::time, '17:00'::time, '#059669', false),
  ('Folga',        '00:00'::time, '00:00'::time, '#64748b', true)
) AS v(nome, hora_inicio, hora_fim, cor, eh_folga)
WHERE NOT EXISTS (SELECT 1 FROM modelos_turno LIMIT 1);

CREATE TABLE IF NOT EXISTS escala_turnos (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  funcionario_id uuid NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  modelo_turno_id uuid REFERENCES modelos_turno(id) ON DELETE SET NULL,
  data date NOT NULL,
  observacao text,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'confirmed', 'completed', 'swapped', 'absent')),
  publicado boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  -- NULL = padrão (folga vai para o calendário, trabalho não)
  exibir_calendario boolean,
  UNIQUE (funcionario_id, data)
);

CREATE TABLE IF NOT EXISTS trocas_turno (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  turno_origem_id uuid NOT NULL REFERENCES escala_turnos(id) ON DELETE CASCADE,
  solicitante_id uuid NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  alvo_funcionario_id uuid NOT NULL REFERENCES funcionarios(id) ON DELETE CASCADE,
  turno_alvo_id uuid REFERENCES escala_turnos(id) ON DELETE SET NULL,
  motivo text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  respondido_em timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS historico_escala (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  acao text NOT NULL,
  descricao text NOT NULL,
  funcionario_id uuid REFERENCES funcionarios(id) ON DELETE SET NULL,
  data_referencia date,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE folgas
  DROP CONSTRAINT IF EXISTS folgas_escala_turno_id_fkey,
  ADD CONSTRAINT folgas_escala_turno_id_fkey
    FOREIGN KEY (escala_turno_id) REFERENCES escala_turnos(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS folgas_escala_turno_unique ON folgas(escala_turno_id);

-- =============================================
-- View de desempenho: junta meta + realizado
--
-- Um funcionário pode ter meta sem venda, venda sem meta, ou ambos.
-- Quando não há meta definida, o percentual é NULL (e não 0), para
-- que esses registros não distorçam a média de atingimento.
-- =============================================
CREATE OR REPLACE VIEW desempenho_mensal
WITH (security_invoker = on) AS
SELECT
  COALESCE(m.funcionario_id, v.funcionario_id)      AS funcionario_id,
  m.id                                              AS meta_id,
  v.id                                              AS venda_id,
  f.nome,
  f.cargo,
  COALESCE(m.mes, v.mes)                            AS mes,
  COALESCE(m.ano, v.ano)                            AS ano,
  COALESCE(m.valor_meta, 0)::numeric(12,2)          AS valor_meta,
  COALESCE(v.valor, 0)::numeric(12,2)               AS valor_realizado,
  v.num_atendimentos,
  CASE
    WHEN COALESCE(v.num_atendimentos, 0) > 0
      THEN ROUND(COALESCE(v.valor, 0) / v.num_atendimentos, 2)::numeric(12,2)
    ELSE NULL
  END                                               AS ticket_medio,
  CASE
    WHEN COALESCE(m.valor_meta, 0) > 0
      THEN ROUND((COALESCE(v.valor, 0) / m.valor_meta) * 100)
    ELSE NULL
  END                                               AS percentual
FROM metas m
FULL OUTER JOIN vendas_funcionario v
  ON  m.funcionario_id = v.funcionario_id
  AND m.mes = v.mes
  AND m.ano = v.ano
JOIN funcionarios f
  ON f.id = COALESCE(m.funcionario_id, v.funcionario_id);

GRANT SELECT ON desempenho_mensal TO anon, authenticated;

-- =============================================
-- View de desempenho da loja: meta do mês contra o total vendido.
--
-- vendas_loja não tem UNIQUE(mes, ano) — pode haver mais de um
-- lançamento no mesmo mês —, então o realizado é a SOMA do período.
-- =============================================
CREATE OR REPLACE VIEW desempenho_loja
WITH (security_invoker = on) AS
WITH vendas AS (
  SELECT mes, ano,
    SUM(valor_total)::numeric(12,2)  AS total,
    SUM(num_atendimentos)            AS total_atendimentos
  FROM vendas_loja
  GROUP BY mes, ano
)
SELECT
  COALESCE(m.mes, v.mes)                   AS mes,
  COALESCE(m.ano, v.ano)                   AS ano,
  COALESCE(m.valor_meta, 0)::numeric(12,2) AS valor_meta,
  COALESCE(v.total, 0)::numeric(12,2)      AS valor_realizado,
  v.total_atendimentos,
  CASE
    WHEN COALESCE(v.total_atendimentos, 0) > 0
      THEN ROUND(COALESCE(v.total, 0) / v.total_atendimentos, 2)::numeric(12,2)
    ELSE NULL
  END                                      AS ticket_medio,
  CASE
    WHEN COALESCE(m.valor_meta, 0) > 0
      THEN ROUND((COALESCE(v.total, 0) / m.valor_meta) * 100)
    ELSE NULL
  END                                      AS percentual
FROM metas_loja m
FULL OUTER JOIN vendas v
  ON m.mes = v.mes AND m.ano = v.ano;

GRANT SELECT ON desempenho_loja TO anon, authenticated;

-- =============================================
-- View de avisos: marca quais ainda estão vigentes, para que o
-- dashboard e o admin usem exatamente a mesma regra de expiração.
-- =============================================
CREATE OR REPLACE VIEW avisos_com_status
WITH (security_invoker = on) AS
SELECT
  a.*,
  (a.data_expiracao IS NULL OR a.data_expiracao >= CURRENT_DATE) AS ativo
FROM avisos a;

GRANT SELECT ON avisos_com_status TO anon, authenticated;

-- =============================================
-- Row Level Security
-- Leitura anônima só nas tabelas sem dado pessoal nem de vendas. O
-- restante do que o dashboard público mostra vem das views publico_*.
-- =============================================
ALTER TABLE entregas            ENABLE ROW LEVEL SECURITY;
ALTER TABLE escalas             ENABLE ROW LEVEL SECURITY;
ALTER TABLE funcionarios        ENABLE ROW LEVEL SECURITY;
ALTER TABLE metas               ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendas_funcionario  ENABLE ROW LEVEL SECURITY;
ALTER TABLE metas_loja          ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendas_loja         ENABLE ROW LEVEL SECURITY;
ALTER TABLE folgas              ENABLE ROW LEVEL SECURITY;
ALTER TABLE produtos_top        ENABLE ROW LEVEL SECURITY;
ALTER TABLE avisos              ENABLE ROW LEVEL SECURITY;
ALTER TABLE reunioes            ENABLE ROW LEVEL SECURITY;
ALTER TABLE reunioes_topicos    ENABLE ROW LEVEL SECURITY;
ALTER TABLE modelos_turno       ENABLE ROW LEVEL SECURITY;
ALTER TABLE escala_turnos       ENABLE ROW LEVEL SECURITY;
ALTER TABLE trocas_turno        ENABLE ROW LEVEL SECURITY;
ALTER TABLE historico_escala    ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Leitura pública - avisos"           ON avisos           FOR SELECT USING (true);
CREATE POLICY "Leitura pública - entregas"         ON entregas         FOR SELECT USING (true);
CREATE POLICY "Leitura pública - escalas"          ON escalas          FOR SELECT USING (true);
CREATE POLICY "Leitura pública - produtos_top"     ON produtos_top     FOR SELECT USING (true);
CREATE POLICY "Leitura pública - reunioes"         ON reunioes         FOR SELECT USING (true);
CREATE POLICY "Leitura pública - reunioes_topicos" ON reunioes_topicos FOR SELECT USING (true);

REVOKE SELECT ON desempenho_mensal FROM anon;
REVOKE SELECT ON desempenho_loja   FROM anon;

-- =============================================
-- Papéis, views públicas, funções e políticas por papel
-- =============================================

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
  papel text NOT NULL DEFAULT 'assinante' CHECK (papel IN ('gestor', 'operador', 'assinante')),
  nome text,
  funcionario_id uuid UNIQUE REFERENCES public.funcionarios(id) ON DELETE SET NULL,
  telefone_login text UNIQUE CHECK (telefone_login IS NULL OR telefone_login ~ '^\+55[1-9][0-9]9[0-9]{8}$'),
  codigo_login text UNIQUE CHECK (codigo_login IS NULL OR codigo_login ~ '^[0-9]{4,12}$'),
  push_habilitado boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- Quem já tem acesso hoje continua com acesso total.
INSERT INTO public.perfis (user_id, papel, nome, push_habilitado)
SELECT u.id, 'gestor', u.email, true FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

-- Contas novas entram sem funções administrativas.
-- Para promover: UPDATE perfis SET papel = 'gestor' WHERE nome = 'email@...';
CREATE OR REPLACE FUNCTION public.criar_perfil_novo_usuario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.perfis (user_id, papel, nome)
  VALUES (NEW.id, 'assinante', coalesce(NEW.phone, NEW.email))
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
AS $$ SELECT coalesce(public.papel_atual() IN ('gestor', 'operador'), false) $$;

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

REVOKE ALL ON FUNCTION public.papel_atual(), public.eh_gestor(), public.eh_membro() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.papel_atual(), public.eh_gestor(), public.eh_membro() TO anon, authenticated;
REVOKE ALL ON FUNCTION public.criar_perfil_novo_usuario() FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Leitura equipe - controle_migracoes" ON public.controle_migracoes;
CREATE POLICY "Leitura equipe - controle_migracoes" ON public.controle_migracoes
  FOR SELECT TO authenticated USING ((select public.eh_membro()));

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


-- Endpoint próprio: a interface nova não pode chamar a exportação antiga
-- antes que esta migração seja aplicada.
CREATE OR REPLACE FUNCTION public.exportar_folgas_calendario(inicio date, fim date)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER
SET search_path = public, pg_temp
AS $$ SELECT public.exportar_escala_calendario(inicio, fim) $$;
REVOKE ALL ON FUNCTION public.exportar_folgas_calendario(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.exportar_folgas_calendario(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.exportar_dias_calendario(inicio date, fim date)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER
SET search_path = public, pg_temp
AS $$ SELECT public.exportar_escala_calendario(inicio, fim) $$;
REVOKE ALL ON FUNCTION public.exportar_dias_calendario(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.exportar_dias_calendario(date, date) TO authenticated;

-- =============================================
-- Índices para melhorar performance
-- =============================================
CREATE INDEX IF NOT EXISTS idx_entregas_mes_ano            ON entregas(mes, ano);
CREATE INDEX IF NOT EXISTS idx_escalas_ativo              ON escalas(ativo);
CREATE INDEX IF NOT EXISTS idx_metas_mes_ano              ON metas(mes, ano);
CREATE INDEX IF NOT EXISTS idx_vendas_funcionario_mes_ano ON vendas_funcionario(mes, ano);
CREATE INDEX IF NOT EXISTS idx_metas_loja_mes_ano         ON metas_loja(mes, ano);
CREATE INDEX IF NOT EXISTS idx_vendas_loja_mes_ano        ON vendas_loja(mes, ano);
CREATE INDEX IF NOT EXISTS idx_folgas_data_inicio         ON folgas(data_inicio);
CREATE INDEX IF NOT EXISTS idx_produtos_top_nome          ON produtos_top(nome);
CREATE INDEX IF NOT EXISTS idx_produtos_top_substancia    ON produtos_top(substancia);
CREATE INDEX IF NOT EXISTS idx_funcionarios_ativo         ON funcionarios(ativo);
CREATE INDEX IF NOT EXISTS idx_avisos_ordem                ON avisos(fixado DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_avisos_expiracao            ON avisos(data_expiracao);

CREATE INDEX IF NOT EXISTS idx_escala_turnos_data        ON escala_turnos(data);
CREATE INDEX IF NOT EXISTS idx_escala_turnos_funcionario ON escala_turnos(funcionario_id, data);
CREATE INDEX IF NOT EXISTS idx_trocas_turno_status       ON trocas_turno(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_historico_escala_created  ON historico_escala(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reunioes_data             ON reunioes(data DESC);
CREATE INDEX IF NOT EXISTS idx_reunioes_topicos_reuniao  ON reunioes_topicos(reuniao_id, ordem);

-- =============================================
-- Ocorrências, transferências, notas de devolução e comunicações
-- (ninguém apaga; permissões por papel)
-- =============================================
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

-- 018: inscrições privadas e histórico de testes Web Push.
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
CREATE POLICY push_inscricoes_ler ON public.push_inscricoes FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.tem_conta_push()));
CREATE POLICY push_inscricoes_criar ON public.push_inscricoes FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND (select public.pode_inscrever_push()));
CREATE POLICY push_inscricoes_remover ON public.push_inscricoes FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) AND (select public.tem_conta_push()));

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
  USING (user_id = (select auth.uid()) AND (select public.tem_conta_push()));
CREATE INDEX IF NOT EXISTS idx_push_entregas_user_data ON public.push_entregas(user_id, criado_em DESC);

-- 019: reserva e intervalo móvel para o teste coletivo.
CREATE TABLE IF NOT EXISTS public.push_disparos_coletivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gestor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  concluido_em timestamptz,
  estado text NOT NULL DEFAULT 'em_andamento'
    CHECK (estado IN ('em_andamento', 'concluido', 'parcial')),
  total_previsto integer NOT NULL CHECK (total_previsto BETWEEN 1 AND 100),
  aceitos integer NOT NULL DEFAULT 0 CHECK (aceitos >= 0),
  falhos integer NOT NULL DEFAULT 0 CHECK (falhos >= 0),
  expirados integer NOT NULL DEFAULT 0 CHECK (expirados >= 0)
);
CREATE INDEX IF NOT EXISTS idx_push_disparos_coletivos_data
  ON public.push_disparos_coletivos(criado_em DESC);
ALTER TABLE public.push_disparos_coletivos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_disparos_coletivos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.push_disparos_coletivos TO service_role;

CREATE OR REPLACE FUNCTION public.reservar_teste_push_coletivo(p_gestor_id uuid, p_total integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF p_total NOT BETWEEN 1 AND 100 OR NOT EXISTS (
    SELECT 1 FROM public.perfis WHERE user_id = p_gestor_id AND papel = 'gestor'
  ) THEN
    RAISE EXCEPTION 'Gestor ou total inválido.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(190019, 1);
  IF EXISTS (SELECT 1 FROM public.push_disparos_coletivos
    WHERE criado_em > now() - interval '24 hours') THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.push_disparos_coletivos (gestor_id, total_previsto)
  VALUES (p_gestor_id, p_total) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.reservar_teste_push_coletivo(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reservar_teste_push_coletivo(uuid, integer) TO service_role;

-- Registra que este banco já nasce na versão mais recente.
INSERT INTO controle_migracoes (versao, descricao)
SELECT v, 'Incluída no schema.sql' FROM unnest(ARRAY[
  '001','002','003','004','006','007','008','009','010','011','012','013','014','015','016','017','018','019','020','021','022'
]) AS v
ON CONFLICT (versao) DO NOTHING;
