-- Testes de permissão (RLS) por papel. Rode com tests/sql/rodar.sh.
-- Qualquer falha interrompe o script com uma mensagem "FALHOU: ...".
\set ON_ERROR_STOP 1

CREATE OR REPLACE FUNCTION pg_temp.ok(cond boolean, msg text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS DISTINCT FROM true THEN RAISE EXCEPTION 'FALHOU: %', msg; END IF;
  RAISE NOTICE 'ok: %', msg;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.falha(sql text, msg text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE sql;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'ok: % (bloqueado: %)', msg, SQLERRM;
    RETURN;
  END;
  RAISE EXCEPTION 'FALHOU: % — o comando deveria ter sido bloqueado', msg;
END $$;

-- ---------- Dados de teste (como superusuário) ----------
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'gestor@teste'),
  ('00000000-0000-0000-0000-0000000000b2', 'operador@teste'),
  ('00000000-0000-0000-0000-0000000000c3', 'sem-perfil@teste'),
  ('00000000-0000-0000-0000-0000000000d4', 'assinante@teste')
ON CONFLICT DO NOTHING;
UPDATE public.perfis SET papel = 'gestor', push_habilitado = true WHERE user_id = '00000000-0000-0000-0000-0000000000a1';
UPDATE public.perfis SET papel = 'operador', push_habilitado = true WHERE user_id = '00000000-0000-0000-0000-0000000000b2';
DELETE FROM public.perfis WHERE user_id = '00000000-0000-0000-0000-0000000000c3';

INSERT INTO public.funcionarios (id, nome, cargo, contato, data_nascimento) VALUES
  ('20000000-0000-0000-0000-000000000001', 'Teste Um', 'Balconista', '22 99999-0000', '1990-12-20'),
  ('20000000-0000-0000-0000-000000000002', 'Teste Dois', 'Caixa', NULL, '1988-01-02')
ON CONFLICT DO NOTHING;
UPDATE public.perfis SET funcionario_id = '20000000-0000-0000-0000-000000000001',
  push_habilitado = true WHERE user_id = '00000000-0000-0000-0000-0000000000d4';

INSERT INTO public.escala_turnos (id, funcionario_id, modelo_turno_id, data)
SELECT '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', id, '2030-01-07'
FROM public.modelos_turno WHERE NOT eh_folga ORDER BY nome LIMIT 1
ON CONFLICT DO NOTHING;
INSERT INTO public.escala_turnos (id, funcionario_id, modelo_turno_id, data)
SELECT '30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', id, '2030-01-07'
FROM public.modelos_turno WHERE eh_folga LIMIT 1
ON CONFLICT DO NOTHING;
INSERT INTO public.trocas_turno (id, turno_origem_id, solicitante_id, alvo_funcionario_id)
VALUES ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

SELECT pg_temp.ok(
  (SELECT papel FROM public.perfis WHERE user_id = '00000000-0000-0000-0000-0000000000d4') = 'assinante',
  'conta nova recebe papel restrito pelo trigger');

-- ---------- Anônimo ----------
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'anon', false);

SELECT pg_temp.ok((SELECT count(*) FROM public.funcionarios) = 0, 'anônimo não lê funcionarios');
SELECT pg_temp.ok((SELECT count(*) FROM public.vendas_funcionario) = 0, 'anônimo não lê vendas por funcionário');
SELECT pg_temp.ok((SELECT count(*) FROM public.metas) = 0, 'anônimo não lê metas');
SELECT pg_temp.ok((SELECT count(*) FROM public.configuracoes) = 0, 'anônimo não lê configurações');
SELECT pg_temp.ok((SELECT count(*) FROM public.publico_funcionarios) >= 2, 'anônimo lê publico_funcionarios');
SELECT pg_temp.ok(NOT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_name = 'publico_funcionarios' AND column_name IN ('contato', 'data_nascimento', 'observacoes_restricao')
), 'publico_funcionarios não expõe contato nem ano de nascimento');
SELECT pg_temp.falha('SELECT * FROM public.desempenho_mensal', 'anônimo não lê desempenho_mensal');
SELECT pg_temp.falha($$INSERT INTO public.avisos (titulo, mensagem) VALUES ('x', 'y')$$, 'anônimo não cria aviso');
SELECT pg_temp.falha($$SELECT public.aprovar_troca('40000000-0000-0000-0000-000000000001')$$, 'anônimo não aprova troca');
RESET ROLE;

-- ---------- Conta sem perfil ----------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', false),
       set_config('request.jwt.claim.role', 'authenticated', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.funcionarios) = 0, 'login sem perfil não lê funcionarios');
SELECT pg_temp.falha($$INSERT INTO public.vendas_loja (mes, ano, valor_total) VALUES (1, 2030, 1)$$,
  'login sem perfil não lança venda');
RESET ROLE;

-- ---------- Operador ----------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.funcionarios) >= 2, 'operador lê funcionarios');
INSERT INTO public.vendas_funcionario (funcionario_id, mes, ano, valor)
VALUES ('20000000-0000-0000-0000-000000000001', 1, 2030, 1234.56);
SELECT pg_temp.ok(true, 'operador lança venda por funcionário');
INSERT INTO public.entregas (mes, ano, quantidade) VALUES (1, 2030, 10);
SELECT pg_temp.ok(true, 'operador lança entregas');
INSERT INTO public.folgas (funcionario_id, data_inicio, data_fim, tipo)
VALUES ('20000000-0000-0000-0000-000000000002', '2030-01-10', '2030-01-10', 'folga');
SELECT pg_temp.ok(true, 'operador lança folga');
SELECT pg_temp.falha($$INSERT INTO public.metas (funcionario_id, mes, ano, valor_meta)
  VALUES ('20000000-0000-0000-0000-000000000001', 1, 2030, 1)$$, 'operador não define meta');
SELECT pg_temp.falha($$INSERT INTO public.avisos (titulo, mensagem) VALUES ('x', 'y')$$, 'operador não publica aviso');
SELECT pg_temp.ok((SELECT count(*) FROM public.configuracoes WHERE chave = 'ranking_pesos') = 1, 'operador lê os pesos do ranking');
UPDATE public.configuracoes SET valor = '{"meta": 0}' WHERE chave = 'ranking_pesos';
SELECT pg_temp.ok((SELECT valor->>'meta' FROM public.configuracoes WHERE chave = 'ranking_pesos') = '10',
  'operador não altera os pesos do ranking');
UPDATE public.funcionarios SET nome = 'Hackeado' WHERE id = '20000000-0000-0000-0000-000000000001';
SELECT pg_temp.ok((SELECT nome FROM public.funcionarios WHERE id = '20000000-0000-0000-0000-000000000001') = 'Teste Um',
  'operador não altera funcionarios');
SELECT pg_temp.falha($$SELECT public.aprovar_troca('40000000-0000-0000-0000-000000000001')$$, 'operador não aprova troca');
UPDATE public.perfis SET papel = 'gestor' WHERE user_id = '00000000-0000-0000-0000-0000000000b2';
RESET ROLE;
SELECT pg_temp.ok((SELECT papel FROM public.perfis WHERE user_id = '00000000-0000-0000-0000-0000000000b2') = 'operador',
  'operador não se promove a gestor');

-- ---------- Gestor ----------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
INSERT INTO public.metas (funcionario_id, mes, ano, valor_meta)
VALUES ('20000000-0000-0000-0000-000000000001', 1, 2030, 5000);
SELECT pg_temp.ok(true, 'gestor define meta');
UPDATE public.configuracoes SET valor = '{"meta": 5, "atendimento": 1, "reaisPorPonto": 0}' WHERE chave = 'ranking_pesos';
SELECT pg_temp.ok((SELECT valor->>'meta' FROM public.configuracoes WHERE chave = 'ranking_pesos') = '5',
  'gestor altera os pesos do ranking');
SELECT pg_temp.ok((SELECT percentual FROM public.desempenho_mensal
  WHERE funcionario_id = '20000000-0000-0000-0000-000000000001' AND mes = 1 AND ano = 2030) = 25,
  'desempenho_mensal calcula 25% para o gestor');

SELECT public.aprovar_troca('40000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok((SELECT status FROM public.trocas_turno WHERE id = '40000000-0000-0000-0000-000000000001') = 'approved',
  'gestor aprova troca');
SELECT pg_temp.ok(
  (SELECT m.eh_folga FROM public.escala_turnos e JOIN public.modelos_turno m ON m.id = e.modelo_turno_id
   WHERE e.id = '30000000-0000-0000-0000-000000000001')
  AND NOT (SELECT m.eh_folga FROM public.escala_turnos e JOIN public.modelos_turno m ON m.id = e.modelo_turno_id
   WHERE e.id = '30000000-0000-0000-0000-000000000002'),
  'troca permuta os turnos dos dois colaboradores');
SELECT pg_temp.ok((SELECT count(*) FROM public.historico_escala WHERE acao = 'troca_aprovada') >= 1,
  'aprovação fica registrada no histórico');
SELECT pg_temp.falha($$SELECT public.aprovar_troca('40000000-0000-0000-0000-000000000001')$$,
  'troca já respondida não é aprovada de novo');
RESET ROLE;

-- Escala pública não mostra faltas
UPDATE public.escala_turnos SET status = 'absent' WHERE id = '30000000-0000-0000-0000-000000000002';
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'anon', false);
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.publico_escala
  WHERE funcionario_id = '20000000-0000-0000-0000-000000000002' AND data = '2030-01-07'),
  'publico_escala esconde faltas');
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM public.publico_escala
  WHERE funcionario_id = '20000000-0000-0000-0000-000000000001' AND data = '2030-01-07'),
  'publico_escala mostra turno publicado');
RESET ROLE;

-- ---------- Ocorrências ----------
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ocorrencias'::regclass),
  'ocorrencias tem RLS ligada');
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity),
  'todas as tabelas do schema public têm RLS');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false),
       set_config('request.jwt.claim.role', 'authenticated', false);
INSERT INTO public.ocorrencias (id, tipo, funcionario_id, data, descricao)
VALUES ('50000000-0000-0000-0000-000000000001', 'orientacao', '20000000-0000-0000-0000-000000000001', '2030-02-01', 'x');
SELECT pg_temp.ok(true, 'gestor registra orientação');
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
INSERT INTO public.ocorrencias (id, tipo, data, contato, meio, descricao, criado_por)
VALUES ('50000000-0000-0000-0000-000000000002', 'comunicacao', '2030-02-02', 'Fulano', 'telefone', 'recado',
        '00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.ocorrencias (id, tipo, data, descricao)
VALUES ('50000000-0000-0000-0000-000000000003', 'problema', '2030-02-02', 'balança');
SELECT pg_temp.ok((SELECT criado_por FROM public.ocorrencias WHERE id = '50000000-0000-0000-0000-000000000002')
  = '00000000-0000-0000-0000-0000000000b2', 'autor é sempre quem está logado');
SELECT pg_temp.ok((SELECT count(*) FROM public.ocorrencias) = 2, 'operador vê só o que ele registrou');
SELECT pg_temp.falha($$INSERT INTO public.ocorrencias (tipo, data, descricao) VALUES ('orientacao', '2030-02-02', 'x')$$,
  'operador não registra orientação');
UPDATE public.ocorrencias SET situacao = 'andamento', providencia = 'retornar'
  WHERE id = '50000000-0000-0000-0000-000000000002';
SELECT pg_temp.ok((SELECT situacao FROM public.ocorrencias WHERE id = '50000000-0000-0000-0000-000000000002') = 'andamento',
  'operador muda a situação de comunicação');
SELECT pg_temp.falha($$UPDATE public.ocorrencias SET descricao = 'outra'
  WHERE id = '50000000-0000-0000-0000-000000000002'$$, 'operador não reescreve o registro');
UPDATE public.ocorrencias SET situacao = 'feito' WHERE id = '50000000-0000-0000-0000-000000000003';
SELECT pg_temp.ok((SELECT situacao FROM public.ocorrencias WHERE id = '50000000-0000-0000-0000-000000000003') = 'aberta',
  'operador não altera ocorrência de outro tipo');
SELECT pg_temp.falha($$DELETE FROM public.ocorrencias$$, 'operador não apaga');
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.ocorrencias) = 3, 'gestor vê tudo');
UPDATE public.ocorrencias SET situacao = 'devolvida', descricao = 'corrigida'
  WHERE id = '50000000-0000-0000-0000-000000000002';
SELECT pg_temp.ok((SELECT descricao FROM public.ocorrencias WHERE id = '50000000-0000-0000-0000-000000000002') = 'corrigida',
  'gestor altera qualquer registro');
SELECT pg_temp.falha($$INSERT INTO public.ocorrencias (tipo, data, descricao) VALUES ('indisponivel', '2030-02-03', 'motivo')$$,
  'indisponível não aceita motivo');
SELECT pg_temp.falha($$DELETE FROM public.ocorrencias$$, 'gestor não apaga');
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.ocorrencias) = 0, 'login sem perfil não lê ocorrências');
SELECT pg_temp.falha($$INSERT INTO public.ocorrencias (tipo, data, descricao) VALUES ('problema', '2030-02-02', 'x')$$,
  'login sem perfil não registra');
RESET ROLE;

SET ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'anon', false);
SELECT pg_temp.falha('SELECT * FROM public.ocorrencias', 'anônimo não lê ocorrências');
RESET ROLE;

-- ---------- Web Push 018 + opt-in da equipe 020 ----------
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.push_inscricoes'::regclass),
  'inscrições têm RLS');
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.push_entregas'::regclass),
  'entregas têm RLS');
SET ROLE anon;
SELECT pg_temp.falha('SELECT * FROM public.push_inscricoes', 'anônimo não lê inscrições');
SELECT pg_temp.falha('SELECT * FROM public.push_entregas', 'anônimo não lê entregas');
RESET ROLE;

-- ---------- Conta restrita 021 ----------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d4', false);
UPDATE public.perfis SET codigo_login = '1234'
  WHERE user_id = '00000000-0000-0000-0000-0000000000d4';
SELECT pg_temp.ok((SELECT codigo_login FROM public.perfis
  WHERE user_id = '00000000-0000-0000-0000-0000000000d4') IS NULL,
  'assinante não altera o próprio código de acesso');
SELECT pg_temp.ok((SELECT count(*) FROM public.funcionarios) = 0,
  'assinante não lê dados internos dos funcionários');
SELECT pg_temp.ok((SELECT count(*) FROM public.publico_funcionarios) >= 2,
  'assinante pode ver o dashboard público');
SELECT pg_temp.falha($$INSERT INTO public.vendas_loja (mes, ano, valor_total)
  VALUES (2, 2030, 1)$$, 'assinante não lança vendas');
SELECT pg_temp.ok((SELECT count(*) FROM public.perfis) = 1,
  'assinante vê somente o próprio perfil');
SELECT pg_temp.ok((SELECT count(*) FROM public.controle_migracoes) = 0,
  'assinante não lê metadados internos de migrations');
SELECT pg_temp.falha('SELECT * FROM public.push_disparos_coletivos',
  'assinante não lê reservas coletivas');
SELECT pg_temp.falha($$SELECT public.reservar_teste_push_coletivo(
  '00000000-0000-0000-0000-0000000000a1', 1)$$,
  'assinante não reserva disparo coletivo');
UPDATE public.perfis SET papel = 'gestor'
  WHERE user_id = '00000000-0000-0000-0000-0000000000d4';
SELECT pg_temp.ok((SELECT papel FROM public.perfis
  WHERE user_id = '00000000-0000-0000-0000-0000000000d4') = 'assinante',
  'assinante não se promove a gestor');
INSERT INTO public.push_inscricoes (id, endpoint, p256dh, auth_secret)
VALUES ('60000000-0000-0000-0000-000000000004',
  'https://fcm.googleapis.com/fcm/send/assinante', repeat('A',87), repeat('B',22));
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 1,
  'assinante vê somente a própria inscrição');
SELECT pg_temp.falha($$INSERT INTO public.push_inscricoes (user_id, endpoint, p256dh, auth_secret)
  VALUES ('00000000-0000-0000-0000-0000000000a1',
    'https://fcm.googleapis.com/fcm/send/outro-assinante', repeat('A',87), repeat('B',22))$$,
  'assinante não inscreve outro usuário');
RESET ROLE;
UPDATE public.perfis SET push_habilitado = false
  WHERE user_id = '00000000-0000-0000-0000-0000000000d4';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d4', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 1,
  'bloqueio preserva acesso à própria inscrição para desativar');
SELECT pg_temp.falha($$INSERT INTO public.push_inscricoes (endpoint, p256dh, auth_secret)
  VALUES ('https://fcm.googleapis.com/fcm/send/bloqueado', repeat('A',87), repeat('B',22))$$,
  'assinante bloqueado não cria inscrição');
DELETE FROM public.push_inscricoes WHERE id = '60000000-0000-0000-0000-000000000004';
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 0,
  'assinante bloqueado ainda desativa a própria inscrição');
RESET ROLE;
UPDATE public.perfis SET push_habilitado = true
  WHERE user_id = '00000000-0000-0000-0000-0000000000d4';
UPDATE public.funcionarios SET ativo = false
  WHERE id = '20000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d4', false);
SELECT pg_temp.falha($$INSERT INTO public.push_inscricoes (endpoint, p256dh, auth_secret)
  VALUES ('https://fcm.googleapis.com/fcm/send/inativo', repeat('A',87), repeat('B',22))$$,
  'funcionário inativo não cria inscrição');
RESET ROLE;
UPDATE public.funcionarios SET ativo = true
  WHERE id = '20000000-0000-0000-0000-000000000001';

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
INSERT INTO public.push_inscricoes (id, endpoint, p256dh, auth_secret)
VALUES ('60000000-0000-0000-0000-000000000001', 'https://fcm.googleapis.com/fcm/send/teste', repeat('A',87), repeat('B',22));
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 1, 'gestor vê a própria inscrição');
SELECT pg_temp.falha($$INSERT INTO public.push_inscricoes (user_id, endpoint, p256dh, auth_secret)
  VALUES ('00000000-0000-0000-0000-0000000000b2', 'https://fcm.googleapis.com/fcm/send/outro', repeat('A',87), repeat('B',22))$$,
  'gestor não inscreve outro usuário');
SELECT pg_temp.falha($$INSERT INTO public.push_entregas (titulo, estado) VALUES ('x', 'aceito')$$,
  'navegador não cria auditoria');
SELECT pg_temp.falha($$UPDATE public.push_inscricoes SET endpoint = 'https://fcm.googleapis.com/fcm/send/alterado'$$,
  'navegador não altera inscrição');
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 0, 'operador não vê inscrição de gestor');
SELECT pg_temp.ok((SELECT count(*) FROM public.push_entregas) = 0, 'operador não vê entregas');
INSERT INTO public.push_inscricoes (id, endpoint, p256dh, auth_secret)
VALUES ('60000000-0000-0000-0000-000000000002',
  'https://fcm.googleapis.com/fcm/send/operador', repeat('A',87), repeat('B',22));
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 1,
  'operador ativa a própria inscrição');
SELECT pg_temp.falha($$INSERT INTO public.push_inscricoes (user_id, endpoint, p256dh, auth_secret)
  VALUES ('00000000-0000-0000-0000-0000000000a1',
    'https://fcm.googleapis.com/fcm/send/forjada', repeat('A',87), repeat('B',22))$$,
  'operador não ativa inscrição de gestor');
DELETE FROM public.push_inscricoes WHERE id = '60000000-0000-0000-0000-000000000001';
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 1,
  'operador não desativa inscrição de gestor');
SELECT pg_temp.falha($$UPDATE public.push_inscricoes SET user_id =
  '00000000-0000-0000-0000-0000000000a1'$$, 'operador não transfere inscrição');
RESET ROLE;

INSERT INTO public.push_entregas (user_id, inscricao_id, titulo, estado, http_status)
VALUES
  ('00000000-0000-0000-0000-0000000000a1', '60000000-0000-0000-0000-000000000001', 'Teste', 'expirado', 410),
  ('00000000-0000-0000-0000-0000000000b2', '60000000-0000-0000-0000-000000000002', 'Teste', 'aceito', 201);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.push_entregas) = 1,
  'operador vê somente o próprio resultado');
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', false);
SELECT pg_temp.falha($$INSERT INTO public.push_inscricoes (endpoint, p256dh, auth_secret)
  VALUES ('https://fcm.googleapis.com/fcm/send/semperfil', repeat('A',87), repeat('B',22))$$,
  'conta sem perfil não faz opt-in');
RESET ROLE;

DELETE FROM public.perfis WHERE user_id = '00000000-0000-0000-0000-0000000000b2';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 0,
  'perfil revogado perde acesso à inscrição');
SELECT pg_temp.ok((SELECT count(*) FROM public.push_entregas) = 0,
  'perfil revogado perde acesso ao histórico');
SELECT pg_temp.falha($$INSERT INTO public.push_inscricoes (endpoint, p256dh, auth_secret)
  VALUES ('https://fcm.googleapis.com/fcm/send/revogado', repeat('A',87), repeat('B',22))$$,
  'perfil revogado não reativa inscrição');
RESET ROLE;
INSERT INTO public.perfis (user_id, papel) VALUES
  ('00000000-0000-0000-0000-0000000000b2', 'operador');
UPDATE public.perfis SET push_habilitado = true WHERE user_id = '00000000-0000-0000-0000-0000000000b2';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 1,
  'inscrição preservada após restauração do perfil');
RESET ROLE;

UPDATE public.perfis SET papel = 'gestor' WHERE user_id = '00000000-0000-0000-0000-0000000000c3';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', false);
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 0, 'outro gestor não vê inscrição alheia');
SELECT pg_temp.ok((SELECT count(*) FROM public.push_entregas) = 0, 'outro gestor não vê entrega alheia');
DELETE FROM public.push_inscricoes;
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 2, 'outro gestor não remove inscrição alheia');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
DELETE FROM public.push_inscricoes WHERE id = '60000000-0000-0000-0000-000000000001';
RESET ROLE;
SELECT pg_temp.ok((SELECT inscricao_id FROM public.push_entregas
  WHERE user_id = '00000000-0000-0000-0000-0000000000a1') IS NULL,
  'remoção de inscrição preserva o histórico');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
DELETE FROM public.push_inscricoes WHERE id = '60000000-0000-0000-0000-000000000002';
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.push_inscricoes) = 0,
  'operador desativa a própria inscrição');
SELECT pg_temp.ok((SELECT inscricao_id FROM public.push_entregas
  WHERE user_id = '00000000-0000-0000-0000-0000000000b2') IS NULL,
  'desativação do operador preserva o próprio histórico');

-- ---------- Teste coletivo 019 ----------
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_class
  WHERE oid = 'public.push_disparos_coletivos'::regclass), 'reservas coletivas têm RLS');
SET ROLE anon;
SELECT pg_temp.falha('SELECT * FROM public.push_disparos_coletivos',
  'anônimo não lê reservas coletivas');
SELECT pg_temp.falha($$SELECT public.reservar_teste_push_coletivo(
  '00000000-0000-0000-0000-0000000000a1', 1)$$, 'anônimo não reserva envio');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
SELECT pg_temp.falha('SELECT * FROM public.push_disparos_coletivos',
  'gestor não lê reservas internas');
SELECT pg_temp.falha($$SELECT public.reservar_teste_push_coletivo(
  '00000000-0000-0000-0000-0000000000a1', 1)$$, 'gestor não contorna a função');
RESET ROLE;
SET ROLE service_role;
SELECT pg_temp.falha($$SELECT public.reservar_teste_push_coletivo(
  '00000000-0000-0000-0000-0000000000b2', 1)$$, 'backend não reserva para operador');
SELECT pg_temp.falha($$SELECT public.reservar_teste_push_coletivo(
  '00000000-0000-0000-0000-0000000000a1', 101)$$, 'backend respeita limite de 100');
SELECT pg_temp.ok(public.reservar_teste_push_coletivo(
  '00000000-0000-0000-0000-0000000000a1', 2) IS NOT NULL,
  'backend reserva primeiro teste coletivo');
SELECT pg_temp.ok(public.reservar_teste_push_coletivo(
  '00000000-0000-0000-0000-0000000000a1', 2) IS NULL,
  'reserva bloqueia repetição dentro de 24 horas');
RESET ROLE;

\echo 'Todos os testes de RLS passaram.'
