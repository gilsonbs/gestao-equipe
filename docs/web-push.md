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
   `migrations/020-push-opt-in-equipe.sql` depois da 019, em ambiente de teste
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
5. Após revisão, implante a função com `supabase functions deploy send-push`
   no projeto de destino. A verificação JWT deve permanecer ativada.
   Implante o site separadamente após configurar a variável pública.

## Uso e comportamento

Gestores e operadores autenticados podem abrir **Notificações** em HTTPS,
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

**Público:** dispositivos que continuam inscritos e cujos donos ainda têm
perfil de gestor ou operador. A inscrição depende da caixa de consentimento,
da permissão do navegador e de um clique em **Ativar neste dispositivo**.
**Desativar** remove apenas a inscrição da própria conta. A migration 020
amplia a RLS individual da 018 para operadores, sem dar acesso a inscrições
alheias ou poder de disparo. Contas sem perfil, aparelhos sem inscrição e
dispositivos sem suporte não entram na contagem. O número da prévia representa
**inscrições elegíveis**, não todos os celulares dos usuários cadastrados.
Em navegador compartilhado, uma inscrição associada a outra conta deve ser
desativada por essa conta antes que a nova pessoa possa ativar a sua.

A prévia mostra o total e a divisão entre dispositivos de gestores e operadores,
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

É preciso um projeto Supabase configurado, migrations 018 a 020 aplicadas em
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
e apaga a base `gestao_equipe_teste`; nunca aponte para produção.
