# Gestão de Equipe

Dashboard interno para acompanhamento de equipe de farmácia: metas, vendas,
folgas e férias, escala da semana, aniversários e produtos mais vendidos.

O dashboard tem duas camadas: **sem login** mostra só o que é seguro expor
(avisos, folgas, escala publicada, aniversários sem o ano, entregas, top
produtos e reuniões); **com login** aparecem também vendas, metas, ritmo de
vendas e ranking. O painel administrativo exige autenticação e tem dois papéis
(gestor e operador). Construído em [Astro](https://astro.build) com
[Supabase](https://supabase.com) como banco, publicado em GitHub Pages.

- **Dashboard:** https://gilsonbs.github.io/gestao-equipe/
- **Admin:** https://gilsonbs.github.io/gestao-equipe/admin/

## Como funciona

O site é totalmente estático: o build gera HTML e o navegador conversa
diretamente com o Supabase usando a chave pública (`anon`). Não há servidor
próprio. Quem protege os dados é o Row Level Security do Postgres:

| Quem | Lê | Escreve |
|---|---|---|
| Visitante sem login | avisos, escalas, entregas, top produtos, reuniões e as views `publico_*` | nada |
| Operador | tudo | vendas (funcionário e loja), entregas, folgas |
| Gestor | tudo | tudo |

As views `publico_funcionarios`, `publico_folgas` e `publico_escala` existem
para o dashboard sem login: expõem nome, cargo, dia/mês do aniversário, folgas
e turnos publicados — nunca telefone, ano de nascimento, restrições, faltas,
vendas ou metas.

## Configuração inicial

### Atualizando um banco que já existe (015 → deploy → 016)

1. Rode `migrations/015-perfis-e-views-publicas.sql` no SQL Editor. É aditiva:
   o site atual continua funcionando.
2. Faça o merge/deploy do front.
3. Rode `migrations/016-fecha-leitura-publica.sql`. Só depois do deploy: ela
   tira a leitura anônima das tabelas que o front antigo usava.

Detalhes e a ordem de todas as migrations em
[`migrations/README.md`](./migrations/README.md).

### 1. Criar o banco no Supabase

Crie um projeto em [supabase.com](https://supabase.com), abra o **SQL Editor**
e execute o conteúdo de [`schema.sql`](./schema.sql). Isso cria as tabelas, a
view de desempenho, as políticas de RLS e os índices.

> **Já rodou uma versão anterior do schema?** Não execute o `schema.sql` de
> novo — isso apagaria os dados. Rode
> [`migrations/001-separa-metas-vendas.sql`](./migrations/001-separa-metas-vendas.sql),
> que converte o banco preservando o que já foi lançado.
>
> Para descobrir em que versão o banco está, veja
> [`migrations/diagnostico.sql`](./migrations/diagnostico.sql).

### 2. Criar o usuário administrador

O login do painel usa e-mail e senha, mas o schema **não** cria nenhum usuário.
No painel do Supabase: **Authentication → Users → Add user**, e preencha
e-mail e senha. Marque **Auto Confirm User** — sem isso o Supabase aguarda a
confirmação por e-mail e o login falha, exibindo apenas "E-mail ou senha
incorretos", sem indicar a causa real.

Repita para cada pessoa que precisar de acesso ao admin.

### 2.1. Desabilitar o cadastro público (obrigatório)

Em **Authentication → Sign In / Providers → Email**, desligue
**"Allow new users to sign up"**.

Isso não é opcional. O Supabase habilita o cadastro por e-mail por padrão, e
embora o app não tenha tela de cadastro, o endpoint `/auth/v1/signup` continua
acessível com a chave `anon` — que é pública e vai embutida no JavaScript do
site. Como as políticas de escrita liberam qualquer sessão autenticada:

```sql
USING ((select auth.role()) = 'authenticated')
```

...qualquer pessoa que encontrasse o site poderia criar a própria conta e
passar a editar funcionários, metas e vendas. Com o cadastro desligado,
existem apenas as contas criadas manualmente no painel.

### 2.2. Papéis: gestor e operador

Toda conta nova entra como **operador** (lança vendas, entregas e folgas e vê
o resto). Para promover alguém a **gestor**, rode no SQL Editor:

```sql
UPDATE perfis SET papel = 'gestor' WHERE nome = 'email@da.pessoa';
```

As contas que já existiam quando a migration 015 foi aplicada viraram gestor
automaticamente. A permissão é aplicada no banco (RLS); a interface apenas
esconde o que o papel não pode usar.

### 3. Rodar localmente

Requer Node 22.23.4 ou superior (exigência do Astro 7).

```bash
npm install
cp .env.example .env
```

Preencha o `.env` com os valores de **Project Settings → API** no Supabase:

```
PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
PUBLIC_SUPABASE_ANON_KEY=sua-chave-anon-publica
```

Depois:

```bash
npm run dev
```

A chave `anon` é pública por natureza — ela vai embutida no JavaScript
entregue ao navegador. Não confunda com a `service_role`, que **nunca** deve
aparecer neste projeto.

### 4. Configurar o deploy

Em **Settings → Secrets and variables → Actions**, crie os secrets:

| Secret | Valor |
|---|---|
| `PUBLIC_SUPABASE_URL` | URL do projeto Supabase |
| `PUBLIC_SUPABASE_ANON_KEY` | Chave `anon` pública |

Em **Settings → Pages → Build and deployment**, defina
**Source: GitHub Actions** — e não "Deploy from a branch". O sinal de que
está correto é o campo de branch desaparecer da tela.

Com a opção errada, o GitHub tenta construir o repositório com Jekyll, que
não entende arquivos `.astro` e falha com *"Invalid YAML front matter"*. E se
o Pages não estiver configurado como GitHub Actions, o job `deploy` termina
em segundos sem executar nenhum passo, porque o ambiente `github-pages` não
pode ser resolvido.

A partir daí, todo push na `main` dispara build e publicação.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento em `localhost:4321` |
| `npm run check` | Verificação de tipos (`astro check`) |
| `npm test` | Testes unitários (Vitest) das regras de negócio em `src/lib` |
| `./tests/sql/rodar.sh` | Instala o schema num Postgres local e testa as permissões por papel |
| `npm run db:tipos` | Gera os tipos TypeScript a partir do banco (requer Supabase CLI e `SUPABASE_PROJECT_ID`) |
| `npm run build` | Gera o site estático em `dist/` |
| `npm run preview` | Serve o build local para conferência |

## Modelo de dados

| Tabela | Guarda |
|---|---|
| `avisos` | Recados para a equipe, exibidos no dashboard |
| `ocorrencias` | Ocorrências, transferências, notas de devolução e comunicações, com andamento |
| `funcionarios` | Nome, cargo, data de nascimento, ativo/inativo |
| `metas` | Meta mensal pactuada por funcionário |
| `vendas_funcionario` | Valor efetivamente vendido por funcionário no mês |
| `metas_loja` | Meta mensal de faturamento da loja |
| `vendas_loja` | Faturamento total da loja no mês |
| `folgas` | Folgas e férias, com data de início e fim |
| `produtos_top` | Produtos mais vendidos, com substância e categoria |
| `perfis` | Papel (gestor/operador) de cada conta do admin |
| `configuracoes` | Ajustes da aplicação, como os pesos do ranking |
| `controle_migracoes` | Quais migrations já rodaram neste banco |
| `escala_turnos`, `modelos_turno`, `trocas_turno`, `historico_escala` | ShiftHub: escala semanal, trocas e auditoria |
| `reunioes`, `reunioes_topicos` | Reuniões e pauta |

Meta e venda são tabelas **separadas** de propósito: um funcionário pode ter
meta sem ter vendido, ou vender sem ter meta definida. A view
`desempenho_mensal` junta as duas e calcula o percentual de atingimento.
Quando não há meta, o percentual é `NULL` — assim quem vendeu sem meta não
entra no cálculo da média do dashboard.

Tanto `metas` quanto `vendas_funcionario` têm
`UNIQUE(funcionario_id, mes, ano)`: existe no máximo um registro de cada por
funcionário por mês.

A meta da loja segue a mesma separação: `metas_loja` guarda o valor pactuado
para o mês e `vendas_loja` o faturamento lançado. A view `desempenho_loja`
junta os dois e calcula o atingimento, que aparece no primeiro indicador do
dashboard. Como `vendas_loja` aceita mais de um lançamento por mês, o
realizado é a **soma** dos registros do período.

Ao contrário das metas por funcionário, `metas_loja` tem `UNIQUE(mes, ano)`:
existe uma única meta de loja por mês, e redefini-la sobrescreve a anterior.

## Ocorrências

A tela **Ocorrências** do admin reúne ocorrências da equipe e da loja,
transferências, notas de devolução e comunicações. Cada registro fica
**aberto**, **em andamento**, **feito** ou **devolvido**, e nada é apagado.

O gestor vê e altera tudo. O operador registra (menos orientação/advertência),
vê só o que ele mesmo registrou e muda o andamento de transferências, notas
de devolução e comunicações. Por LGPD, "indisponível" não aceita texto, e os
demais campos não devem receber motivo médico.

Requer a migration `017-ocorrencias.sql`.

## Avisos

O admin publica recados em **Avisos**, e eles aparecem no topo do dashboard.
Cada aviso tem um tipo — informativo, atenção ou urgente — que define a cor da
faixa lateral, e pode ser fixado para ficar sempre no topo.

A **validade** é opcional. Quando definida, o aviso sai do dashboard no dia
seguinte ao vencimento e passa para o **histórico**, um painel recolhível no
fim da página onde a equipe consulta o que já foi comunicado. Sem validade, o
aviso fica no ar até ser removido manualmente.

A regra de expiração vive na view `avisos_com_status`, e não no código das
páginas, para que dashboard e admin nunca discordem sobre o que está vigente.

## Estrutura

```
src/
├── layouts/AdminLayout.astro   Casca do admin: menu lateral e proteção de rota
├── components/Head.astro       <head> comum: ícones, PWA, tema claro/escuro
├── lib/
│   ├── supabase.ts             Cliente do Supabase e tipos das tabelas
│   ├── auth.ts                 Sessão, papel do usuário e aviso de sessão expirada
│   ├── dates.ts                Datas sempre no fuso local (nunca UTC)
│   ├── format.ts               escapeHtml, moeda, números e meses
│   ├── ranking.ts / ritmo.ts   Regras do ranking e da projeção de vendas
│   ├── ocorrencias.ts          Regras do painel de ocorrências
│   ├── csv.ts                  Leitura (Excel BR) e geração de CSV
│   ├── acoes.ts                Delegação de cliques (data-acao)
│   └── ui.ts                   Toasts e mensagens de erro amigáveis
├── pages/
│   ├── index.astro             Dashboard público
│   ├── 404.astro
│   └── admin/                  Login e telas de CRUD
└── styles/global.css           Design system: variáveis, tema escuro, componentes
tests/
├── unit/                       Testes Vitest de src/lib
└── sql/                        Stub do Supabase + testes de RLS (rodam no CI)
```

## Lançamento rápido de vendas

**Admin → Lançar Vendas** mostra todos os funcionários ativos do mês numa
grade: digite os valores, use Enter para descer e cole uma coluna inteira do
Excel no primeiro campo. Tudo é salvo de uma vez. Valores com vírgula
(`1.234,56`) são aceitos.

## Ranking operacional

A pontuação é `% da meta × peso + atendimentos × peso + vendas ÷ R$ por ponto`.
Os pesos ficam em **Metas → Pesos do Ranking Operacional**, e a fórmula
vigente aparece no próprio card do dashboard.

## Exportação

Além do PDF do dashboard, há CSV (abre direto no Excel em português) no
**Relatório** (loja e por funcionário) e na tela de **Lançar Vendas**.

## Instalar no celular

O site é um PWA: no Chrome do Android, menu **⋮ → Instalar app**; no iPhone,
**Compartilhar → Adicionar à Tela de Início**. Sem internet, abre a última
versão vista. O botão 🌙/☀️ alterna o tema escuro.

## Teste de Web Push

Gestores podem ativar notificações no próprio dispositivo e enviar um teste
pela tela **Admin → Notificações**. Configuração e implantação estão em
[`docs/web-push.md`](./docs/web-push.md).
O teste coletivo é uma ação separada, com confirmação, e alcança dispositivos
inscritos voluntariamente por gestores, operadores e destinatários liberados.
Somente gestores podem disparar. O gestor cria contas restritas por celular no
cadastro de **Funcionários**, ou em **Acessos Push**, e controla quem pode receber; cada pessoa ativa ou
desativa a própria inscrição no celular.

## Exportar ShiftHub para o calendário

Execute as migrações 012 e 013 no SQL Editor do Supabase, após a 011.
A 013 remove apenas os horários vinculados à exportação anterior, limpa as
observações das folgas exportadas e restringe os dados do ShiftHub a usuários
autenticados. Férias, folgas e horários manuais são preservados.

No ShiftHub (somente no admin), selecione a semana e clique em
**Exportar folgas para calendário**. Apenas folgas publicadas de funcionários
ativos, sem falta e sem conflito com registros manuais, serão exportadas.
A grade sinaliza **Vai para o calendário** ou **Registro manual preservado**.
O filtro de cargo não limita a exportação: ela inclui toda a equipe.

O calendário público continua exibindo folgas e férias, sem identificação
ShiftHub. A operação pode ser repetida para atualizar a semana sem duplicar.
Ao editar uma folga exportada no calendário administrativo, ela passa a ser
manual e é preservada nas próximas exportações. Após alterações na escala ou
trocas, exporte novamente. Excluir um turno remove a folga vinculada.

## Importar produtos por CSV

A tela **Top Produtos** aceita importação de planilha. O arquivo precisa ter
cabeçalho, e a única coluna obrigatória é `nome`:

```csv
nome,substancia,categoria,quantidade,mes,ano
Dipirona 500mg,Dipirona Monoidratada,Analgésico,320,4,2025
```

Vírgula e ponto e vírgula funcionam como separador. O arquivo é lido como
UTF-8 — se os acentos aparecerem quebrados, salve a planilha nesse formato
antes de importar.


### Selecionar dias específicos para o calendário

Execute a migração 014 após a 013. Na grade ou na edição do turno, use
**Exibir no calendário** e depois **Exportar seleção para calendário**.
Folgas ficam marcadas por padrão. Horários de trabalho só são incluídos
quando marcados explicitamente, com início e fim, sem identificação ShiftHub.
Desmarcar e reexportar remove apenas o lançamento vinculado. Registros
manuais e férias continuam preservados. A seleção é salva por pessoa e data.

