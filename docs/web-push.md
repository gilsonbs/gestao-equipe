# Web Push

O teste individual envia somente ao dispositivo do gestor que clicou em
**Enviar teste**. O teste coletivo exige uma segunda ação explícita e uma
confirmação após a prévia do público. Não existe disparo automático para a
equipe. A chave VAPID privada e a chave `service_role` ficam apenas nos
secrets da Edge Function.

## Preparação

1. Gere um par VAPID com `npx web-push generate-vapid-keys` em um ambiente
   seguro. Guarde a chave privada fora do repositório e do GitHub.
2. No Supabase, após revisão, aplique `migrations/018-web-push.sql` **depois**
   da 017, `migrations/019-push-coletivo.sql` depois da 018 e
   `migrations/020-push-opt-in-equipe.sql` depois da 019 e
   `migrations/021-acesso-push-por-celular.sql` depois da 020 e
   `migrations/022-acesso-push-por-codigo.sql` depois da 021, em ambiente de teste
   primeiro. São aditivas e preservam as inscrições existentes.
   Não rode `schema.sql` em um banco existente.
3. Configure os secrets da função `send-push` no Supabase:

   | Secret | Valor |
   |---|---|
   | `VAPID_PUBLIC_KEY` | Chave pública gerada |
   | `VAPID_PRIVATE_KEY` | Chave privada gerada |
   | `VAPID_SUBJECT` | `mailto:seu-email@dominio.com` |
   | `PUSH_ALLOWED_ORIGIN` | Origem exata do site, por exemplo `https://gilsonbs.github.io` |

   `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` precisam
   estar disponíveis no ambiente da função. Em projetos hospedados, confira
   os secrets fornecidos pelo Supabase. Nunca use `service_role` no frontend.
4. Configure `PUBLIC_VAPID_PUBLIC_KEY` com a **mesma chave pública** no build
   do site. Para GitHub Actions, use a variável de repositório
   `PUBLIC_VAPID_PUBLIC_KEY` em **Settings → Secrets and variables → Actions →
   Variables**. Ela pode ser pública. Não coloque a chave privada nas
   variáveis `PUBLIC_*` nem no GitHub.
5. Após revisão, implante `send-push` e `manage-push-recipients` no mesmo projeto.
   A verificação JWT deve permanecer ativada nas duas funções.
   Implante o site separadamente após configurar a variável pública.

### Contas de destinatários por código

A migration 021 cria o papel `assinante` para novas contas. Esse papel não é
`operador`: não libera vendas, entregas, folgas nem a leitura das tabelas
internas. Gestores e operadores existentes mantêm seus papéis e a capacidade
de ativar a própria inscrição. Novas contas que devam ser de operador precisam
ser promovidas explicitamente por um gestor.

O Supabase Auth não oferece login nativo por nome de usuário. Para permitir
um código sem provedor de SMS, o gestor cria um código numérico único de 4 a
12 dígitos. O aplicativo o transforma de forma determinística em um endereço
interno no domínio reservado `.invalid` e usa o Auth por e-mail e senha, que
já está ativo. Não existe caixa postal nesse domínio; fluxos de confirmação,
recuperação e avisos por e-mail não funcionam para essas contas. Deixe o
cadastro público desativado. A criação administrativa
marca o endereço interno como confirmado. Antes de cadastrar pessoas reais,
valide em uma conta de teste que o Supabase hospedado aceita esse formato e
permite o login. Se ele recusar, pare e revise o método; não use um domínio
de outra pessoa nem dados falsos de Twilio.

No painel de gestor, abra **Funcionários**, cadastre ou edite a pessoa e preencha
**Código de acesso** e **Senha inicial** na seção de notificações antes de salvar.
O campo livre **Contato** continua separado e não cria acesso. Também é possível
criar a conta em **Acessos Push** depois que o funcionário já existe. O formulário
chama `manage-push-recipients`, que confere o JWT e
o papel de gestor antes de usar a API administrativa de Auth no backend. A
senha não é salva nas tabelas do aplicativo e deve ser entregue por canal privado.
O código não substitui a senha, que exige pelo menos 12 caracteres. A migration
022 é aditiva: preserva `telefone_login`, as contas anteriores e as inscrições.

A pessoa entra no site com código e senha, vê o dashboard público e a página
**Notificações**. Ela precisa consentir, autorizar o navegador e ativar cada
aparelho. O gestor pode liberar ou bloquear o recebimento por conta em
**Funcionários** ou **Acessos Push**. O bloqueio impede novas inscrições e exclui dispositivos
existentes da prévia e do envio, mas permite que a pessoa remova sua inscrição
local. O gestor também pode redefinir a senha; sem caixa postal, a
recuperação depende dele. Revise o vínculo e bloqueie o recebimento quando
um funcionário sair. Uma conta antiga por telefone continua preservada.
Para ela entrar pelo login anterior, informe o número no formato `+55` com DDD.

## Uso e comportamento

Gestores, operadores e assinantes liberados podem abrir **Notificações** em HTTPS,
marcar o consentimento e ativar cada dispositivo que desejam incluir. Também
podem desativar somente a própria inscrição. No iPhone, instale o site na Tela
de Início e abra o app antes de ativar. Apenas gestores veem os botões de
teste; o backend confere novamente o papel antes de qualquer disparo. Cada
pessoa vê somente o próprio histórico. Aceitação HTTP não garante exibição no
dispositivo.

O backend valida o JWT e consulta o papel atual no banco. No teste individual,
limita o envio ao `user_id` dono da inscrição e permite um teste por minuto por
inscrição. Antes de enviar, valida o endpoint HTTPS contra padrões estritos de
FCM, Mozilla, Apple e Windows Push. Outros provedores exigem revisão explícita
da lista em `supabase/functions/send-push/security.ts`. Respostas 404 ou 410
são registradas como expiradas e a inscrição é removida; o histórico permanece.

### Teste coletivo

**Público:** dispositivos que continuam inscritos e cujos donos têm
perfil de gestor, operador ou assinante liberado. O assinante também deve estar
vinculado a um funcionário ativo. A inscrição depende da caixa de consentimento,
da permissão do navegador e de um clique em **Ativar neste dispositivo**.
**Desativar** remove apenas a inscrição da própria conta. A migration 020
amplia a RLS individual da 018 para operadores, sem dar acesso a inscrições
alheias ou poder de disparo. Contas sem perfil, aparelhos sem inscrição e
dispositivos sem suporte não entram na contagem. O número da prévia representa
**inscrições elegíveis**, não todos os celulares dos usuários cadastrados.
Em navegador compartilhado, uma inscrição associada a outra conta deve ser
desativada por essa conta antes que a nova pessoa possa ativar a sua.

A prévia mostra o total e a divisão entre dispositivos de gestores, operadores e assinantes,
sem IDs, endpoints, chaves ou nomes. O gestor
confirma a mensagem fixa antes do envio; o servidor confere novamente o total,
o papel e a existência de cada inscrição. A mensagem não pode ser editada pelo
navegador. A função usa páginas de 50 registros, limita o público a 100
dispositivos e a varredura a 500 registros. Se atingir um limite sem conferir
todo o público, **recusa o envio**, sem mandar a uma parte arbitrária. Um
registro reservado no banco bloqueia novos disparos coletivos por 24 horas,
inclusive se o processo falhar parcialmente. O backend envia em grupos de
cinco e registra aceitos, falhos e expirados. A prévia pode mudar antes da
confirmação; nesse caso o envio é recusado e deve ser conferido de novo.

Uma inscrição pode ser removida ou o papel pode mudar durante a execução. A
função confere novamente o papel do emissor, os perfis dos inscritos e a
existência das inscrições antes de cada grupo. Ela contabiliza os que
deixaram de ser elegíveis como ignorados. Como qualquer envio externo, ainda
há uma pequena janela de corrida entre a última consulta e a requisição. Uma
falha de auditoria interrompe os grupos restantes e marca o disparo como
parcial. **Aceitação pelo serviço de Push não garante que a notificação foi
exibida no dispositivo.**

### Validação em aparelhos reais, após revisão e implantação autorizada

É preciso um projeto Supabase configurado, migrations 018 a 022 aplicadas em
ordem, a função e o site implantados, VAPID público no site e VAPID privado
somente no backend, HTTPS, contas com perfil e navegadores compatíveis. Cada
pessoa deve entrar e ativar voluntariamente cada aparelho. Compare a prévia
com os aparelhos inscritos; um gestor confirma um único teste coletivo.
Confira o histórico de aceitação e confirme manualmente em cada aparelho se a
notificação apareceu. A contagem de aceites do serviço não mede visualização.

## Verificação local

Rode `npm run check`, `npm test` e `npm run build`. Os testes unitários do
coletivo usam dados falsos em memória, sem rede. Para testar RLS, use
`tests/sql/rodar.sh` em um PostgreSQL **local descartável**. Esse script cria
uma base de teste com nome temporário e remove somente essa base; nunca aponte
para produção.
