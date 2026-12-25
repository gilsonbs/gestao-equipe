import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { deliveryState, validPushEndpoint } from './security.ts';

const origin = Deno.env.get('PUSH_ALLOWED_ORIGIN');
const cors = {
  'Access-Control-Allow-Origin': origin ?? '',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
};

function reply(status: number, body: object): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

Deno.serve(async (req) => {
  if (!origin || req.headers.get('origin') !== origin) return reply(403, { error: 'Origem não autorizada.' });
  if (req.method === 'OPTIONS') return reply(204, {});
  if (req.method !== 'POST') return reply(405, { error: 'Método inválido.' });
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'Sessão necessária.' });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT');
  if (!url || !anonKey || !serviceKey || !publicKey || !privateKey || !subject) {
    return reply(503, { error: 'Web Push não configurado no servidor.' });
  }

  const authClient = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);
  if (authError || !user) return reply(401, { error: 'Sessão inválida.' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: profile, error: profileError } = await admin.from('perfis')
    .select('papel').eq('user_id', user.id).maybeSingle();
  if (profileError) return reply(503, { error: 'Não foi possível validar o papel.' });
  if (profile?.papel !== 'gestor') return reply(403, { error: 'Apenas gestores podem enviar testes.' });

  let body: unknown;
  try { body = await req.json(); } catch { return reply(400, { error: 'JSON inválido.' }); }
  const subscriptionId = typeof body === 'object' && body !== null && 'subscriptionId' in body
    ? (body as { subscriptionId: unknown }).subscriptionId : null;
  if (typeof subscriptionId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(subscriptionId)) {
    return reply(400, { error: 'Dispositivo inválido.' });
  }
  const { data: sub, error: subError } = await admin.from('push_inscricoes')
    .select('id,user_id,endpoint,p256dh,auth_secret').eq('id', subscriptionId).eq('user_id', user.id).maybeSingle();
  if (subError) return reply(503, { error: 'Não foi possível consultar o dispositivo.' });
  if (!sub) return reply(404, { error: 'Dispositivo não encontrado.' });
  if (!validPushEndpoint(sub.endpoint)) return reply(422, { error: 'Endpoint de Push não autorizado.' });

  const { data: recent, error: recentError } = await admin.from('push_entregas')
    .select('id').eq('inscricao_id', sub.id).gte('criado_em', new Date(Date.now() - 60_000).toISOString()).limit(1);
  if (recentError) return reply(503, { error: 'Não foi possível consultar o histórico.' });
  if (recent?.length) return reply(429, { error: 'Aguarde um minuto para repetir o teste.' });

  let status: number | null = null;
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    const response = await webpush.sendNotification({
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth_secret },
    }, JSON.stringify({ title: 'Teste de notificações', body: 'Seu dispositivo está recebendo notificações.', url: './admin/notificacoes/', tag: 'push-teste' }),
    { TTL: 60, contentEncoding: 'aes128gcm' });
    status = response.statusCode;
  } catch (error) {
    status = typeof error === 'object' && error !== null && 'statusCode' in error &&
      typeof error.statusCode === 'number' ? error.statusCode : null;
  }
  const state = deliveryState(status);
  const { error: auditError } = await admin.from('push_entregas').insert({
    user_id: user.id, inscricao_id: sub.id, titulo: 'Teste de notificações', estado: state, http_status: status,
  });
  if (auditError) return reply(503, { error: 'Falha ao registrar a entrega.' });
  if (state === 'expirado') {
    const { error: deleteError } = await admin.from('push_inscricoes').delete().eq('id', sub.id).eq('user_id', user.id);
    if (deleteError) return reply(503, { error: 'Inscrição expirada; falha ao removê-la.' });
  }
  return reply(state === 'aceito' ? 200 : 502, { state, status });
});
