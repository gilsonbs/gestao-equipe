# Web Push

O teste envia uma notificação somente ao dispositivo do gestor que clicou em
**Enviar teste**. Não existe disparo automático para a equipe. A chave VAPID
privada e a chave `service_role` ficam apenas nos secrets da Edge Function.

## Preparação

1. Gere um par VAPID com `npx web-push generate-vapid-keys` em um ambiente
   seguro. Guarde a chave privada fora do repositório e do GitHub.
2. No Supabase, aplique `migrations/018-web-push.sql` **depois** da 017, em
   ambiente de teste primeiro. Ela só cria tabelas e políticas; não apaga
   dados existentes. Não rode `schema.sql` em um banco existente.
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

No painel de gestor, abra **Notificações** em HTTPS. Ative o dispositivo e
envie o teste. No iPhone, instale o site na Tela de Início e abra o app antes
de ativar. O histórico mostra aceitação pelo serviço de Push, falha ou
inscrição expirada. Aceitação HTTP não garante exibição no dispositivo.

O backend valida o JWT, consulta o papel atual no banco, limita o envio ao
`user_id` dono da inscrição e permite um teste por minuto por inscrição. Antes
de enviar, aceita apenas endpoints HTTPS de FCM, Mozilla e Apple, sem porta,
credenciais, query ou fragmento. Outros provedores exigem revisão explícita
da lista em `supabase/functions/send-push/security.ts`. Respostas 404 ou 410
são registradas como expiradas e a inscrição é removida; o histórico permanece.

## Verificação local

Rode `npm run check`, `npm test` e `npm run build`. Para testar RLS, use
`tests/sql/rodar.sh` em um PostgreSQL **local descartável**. Esse script cria
e apaga a base `gestao_equipe_teste`; nunca aponte para produção.
