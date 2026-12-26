# Migrations

Cada arquivo leva o banco de uma versão para a seguinte. Rode **em ordem**,
no SQL Editor do Supabase, colando o arquivo inteiro e clicando em **Run**
sem nenhum trecho selecionado.

| Versão | Arquivo | O que faz |
|---|---|---|
| 001 | `001-separa-metas-vendas.sql` | Separa meta e venda em tabelas próprias |
| 002 | `002-avisos.sql` | Avisos para a equipe |
| 003 | `003-meta-loja.sql` | Meta mensal da loja |
| 004 | `004-produtos-campos-extra.sql` | Código, laboratório e preços em produtos |
| 005 | — | **Número não utilizado.** Nunca existiu uma migration 005; pode pular. |
| 006 | `006-num-atendimentos.sql` | Número de atendimentos e ticket médio |
| 007 | `007-escalas.sql` | Escalas de trabalho |
| 008 | `008-entregas.sql` | Entregas por mês |
| 009 | `009-folgas-horario.sql` | Tipo "horário" nas folgas |
| 010 | `010-reunioes.sql` | Reuniões e tópicos de pauta |
| 011 | `011-shifthub-turnos.sql` | ShiftHub: turnos, trocas e auditoria |
| 012 | `012-shifthub-calendario.sql` | Exportação da escala para o calendário |
| 013 | `013-calendario-somente-folgas.sql` | Exporta só folgas; ShiftHub restrito ao admin |
| 014 | `014-selecao-calendario.sql` | Seleção de dias para o calendário |
| 015 | `015-perfis-e-views-publicas.sql` | Papéis gestor/operador, views públicas, troca atômica |
| 016 | `016-fecha-leitura-publica.sql` | Fecha a leitura anônima de dados pessoais e vendas |
| 017 | `017-ocorrencias.sql` | Ocorrências, transferências, notas de devolução e comunicações |
| 018 | `018-web-push.sql` | Inscrições privadas e auditoria de teste Web Push |
| 019 | `019-push-coletivo.sql` | Reserva atômica e limite de teste coletivo |
| 020 | `020-push-opt-in-equipe.sql` | Opt-in individual de gestores e operadores, sem acesso cruzado |
| 021 | `021-acesso-push-por-celular.sql` | Contas restritas por celular, vinculadas a funcionários, com liberação de recebimento |
| 022 | `022-acesso-push-por-codigo.sql` | Código numérico de acesso para contas restritas, sem depender de Phone Auth |

## Em que versão está o meu banco?

Rode [`diagnostico.sql`](./diagnostico.sql). Ele mostra ✅/❌ para cada
versão. A partir da 015 as migrations também se registram na tabela
`controle_migracoes`.

## Ordem especial: 015 → deploy → 016

A 015 é aditiva e pode ser aplicada a qualquer momento. A 016 tira a
leitura anônima das tabelas que o dashboard antigo usa, então ela só deve
rodar **depois** que o front novo estiver publicado.

## Banco novo

Para um projeto Supabase vazio, rode apenas o [`schema.sql`](../schema.sql):
ele já corresponde a todas as migrations acima aplicadas.

## Testes

O CI instala o `schema.sql` num Postgres, reaplica 015, 016, 017, 018, 019, 020, 021 e 022 (elas precisam
poder rodar duas vezes sem erro) e executa `tests/sql/90-rls.sql`, que
confere o que anônimo, operador e gestor podem ler e escrever. Para rodar
localmente:

```bash
PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres ./tests/sql/rodar.sh
```

O script recusa um banco remoto ou uma base de teste que já exista. A checagem
de atualização 020 → 021 usa o schema anterior e os arquivos
`tests/sql/80-pre-021.sql` e `tests/sql/81-post-021.sql` em um PostgreSQL
descartável; ela confirma que papéis e inscrições existentes são preservados.
A checagem 021 → 022 usa `tests/sql/82-pre-022.sql` e
`tests/sql/83-post-022.sql` para conferir a preservação de contas por celular.

## Regras para novas migrations

1. Número seguinte ao último (022…), nunca reaproveitar.
2. Envolver em `BEGIN; … COMMIT;` e usar `IF NOT EXISTS` / `DROP … IF EXISTS`
   para que reaplicar não quebre nada.
3. Terminar com `INSERT INTO public.controle_migracoes …`.
4. Refletir a mudança no `schema.sql` e, se mexer em permissão, em
   `tests/sql/90-rls.sql`.
