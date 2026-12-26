-- =============================================
-- Diagnóstico: em que versão está o banco?
-- Rode no SQL Editor do Supabase. Só lê, não altera nada.
--
-- A partir da 015, cada migration se registra em controle_migracoes.
-- Para as anteriores, o diagnóstico procura os objetos que cada uma cria.
-- =============================================
WITH checagens(versao, descricao, aplicada) AS (
  VALUES
    ('001', 'metas e vendas separadas',
      to_regclass('public.vendas_funcionario') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'metas' AND column_name = 'valor_realizado')),
    ('002', 'avisos',                    to_regclass('public.avisos_com_status') IS NOT NULL),
    ('003', 'meta da loja',              to_regclass('public.desempenho_loja') IS NOT NULL),
    ('004', 'produtos: campos extras',   EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'produtos_top' AND column_name = 'laboratorio')),
    ('005', '(número não utilizado)',    true),
    ('006', 'número de atendimentos',    EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'vendas_funcionario' AND column_name = 'num_atendimentos')),
    ('007', 'escalas',                   to_regclass('public.escalas') IS NOT NULL),
    ('008', 'entregas',                  to_regclass('public.entregas') IS NOT NULL),
    ('009', 'folgas: tipo horário',      EXISTS (SELECT 1 FROM pg_constraint
        WHERE conname = 'folgas_tipo_check' AND pg_get_constraintdef(oid) LIKE '%horario%')),
    ('010', 'reuniões',                  to_regclass('public.reunioes') IS NOT NULL),
    ('011', 'ShiftHub',                  to_regclass('public.escala_turnos') IS NOT NULL),
    ('012', 'exportação p/ calendário',  EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'folgas' AND column_name = 'escala_turno_id')),
    ('013', 'ShiftHub restrito ao admin', to_regprocedure('public.exportar_folgas_calendario(date,date)') IS NOT NULL),
    ('014', 'seleção de dias p/ calendário', EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'escala_turnos' AND column_name = 'exibir_calendario')),
    ('015', 'perfis gestor/operador e views públicas', to_regclass('public.perfis') IS NOT NULL),
    ('016', 'leitura anônima fechada',   NOT EXISTS (SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'funcionarios' AND policyname = 'Leitura pública - funcionarios')),
    ('017', 'painel de ocorrências',     to_regclass('public.ocorrencias') IS NOT NULL),
    ('018', 'inscrições Web Push',       to_regclass('public.push_inscricoes') IS NOT NULL),
    ('019', 'teste coletivo Web Push',  to_regclass('public.push_disparos_coletivos') IS NOT NULL),
    ('020', 'opt-in Web Push da equipe', EXISTS (SELECT 1 FROM public.controle_migracoes
      WHERE versao = '020')),
    ('021', 'acesso restrito por celular', EXISTS (SELECT 1 FROM public.controle_migracoes
      WHERE versao = '021') AND EXISTS (SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'push_inscricoes'
        AND policyname = 'push_inscricoes_criar')),
    ('022', 'acesso restrito por codigo', EXISTS (SELECT 1 FROM public.controle_migracoes
      WHERE versao = '022') AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'perfis' AND column_name = 'codigo_login'))
)
SELECT
  versao,
  descricao,
  CASE WHEN aplicada THEN '✅ aplicada' ELSE '❌ FALTANDO' END AS situacao
FROM checagens
ORDER BY versao;
