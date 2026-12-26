import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { deliveryState, validPushEndpoint } from './security.ts';
import {
  COLLECTIVE_BODY, COLLECTIVE_TITLE, MAX_RECIPIENTS,
  collectEligibleSubscriptions, eligibleProfileRoles, processCollective, validExpectedCount,
  type EligibleRole, type ProfileRow, type PushSubscriptionRow,
} from './collective.ts';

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
    .select('papel,push_habilitado').eq('user_id', user.id).maybeSingle();
  if (profileError) return reply(503, { error: 'Não foi possível validar o papel.' });
  if (profile?.papel !== 'gestor') return reply(403, { error: 'Apenas gestores podem enviar testes.' });

  let body: unknown;
  try { body = await req.json(); } catch { return reply(400, { error: 'JSON inválido.' }); }
  const action = typeof body === 'object' && body !== null && 'action' in body
    ? (body as { action: unknown }).action : null;
  if (action === 'preview-collective' || action === 'send-collective') {
    const pageAfter = async (cursor: string | null, size: number): Promise<PushSubscriptionRow[]> => {
      let query = admin.from('push_inscricoes').select('id,user_id,endpoint,p256dh,auth_secret')
        .order('id', { ascending: true }).limit(size);
      if (cursor) query = query.gt('id', cursor);
      const { data, error } = await query;
      if (error || !data) throw new Error('Falha ao consultar inscrições.');
      return data;
    };
    const eligibleRoles = async (userIds: string[]): Promise<Map<string, EligibleRole>> => {
      if (!userIds.length) return new Map();
      const { data, error } = await admin.from('perfis')
        .select('user_id,papel,funcionario_id,push_habilitado')
        .in('user_id', userIds).in('papel', ['gestor', 'operador', 'assinante'])
        .eq('push_habilitado', true);
      if (error || !data) throw new Error('Falha ao consultar permissões.');
      const employeeIds = data.filter(row => row.papel === 'assinante' && row.funcionario_id)
        .map(row => row.funcionario_id as string);
      let activeEmployees = new Set<string>();
      if (employeeIds.length) {
        const { data: employees, error: employeesError } = await admin.from('funcionarios')
          .select('id').in('id', employeeIds).eq('ativo', true);
        if (employeesError || !employees) throw new Error('Falha ao conferir funcionários.');
        activeEmployees = new Set(employees.map(employee => employee.id));
      }
      return eligibleProfileRoles(data as ProfileRow[], activeEmployees);
    };
    let audience;
    try { audience = await collectEligibleSubscriptions(pageAfter, eligibleRoles); }
    catch { return reply(503, { error: 'Não foi possível conferir o público.' }); }
    if (audience.tooMany) return reply(409, {
      error: `O limite seguro de ${MAX_RECIPIENTS} dispositivos ou de varredura foi atingido. Nenhuma notificação foi enviada.`,
    });
    const count = audience.subscriptions.length;
    if (action === 'preview-collective') {
      const { data: last, error } = await admin.from('push_disparos_coletivos')
        .select('criado_em').order('criado_em', { ascending: false }).limit(1).maybeSingle();
      if (error) return reply(503, { error: 'Não foi possível consultar o limite de envio.' });
      const nextAllowedAt = last && Date.parse(last.criado_em) + 86_400_000 > Date.now()
        ? new Date(Date.parse(last.criado_em) + 86_400_000).toISOString() : null;
      return reply(200, { count, managers: audience.managers, operators: audience.operators,
        subscribers: audience.subscribers,
        maxRecipients: MAX_RECIPIENTS, nextAllowedAt });
    }
    const expectedCount = typeof body === 'object' && body !== null && 'expectedCount' in body
      ? (body as { expectedCount: unknown }).expectedCount : null;
    const expectedManagers = typeof body === 'object' && body !== null && 'expectedManagers' in body
      ? (body as { expectedManagers: unknown }).expectedManagers : null;
    const expectedOperators = typeof body === 'object' && body !== null && 'expectedOperators' in body
      ? (body as { expectedOperators: unknown }).expectedOperators : null;
    const expectedSubscribers = typeof body === 'object' && body !== null && 'expectedSubscribers' in body
      ? (body as { expectedSubscribers: unknown }).expectedSubscribers : null;
    if (!validExpectedCount(expectedCount) || expectedCount !== count ||
      expectedManagers !== audience.managers || expectedOperators !== audience.operators ||
      expectedSubscribers !== audience.subscribers) {
      return reply(409, { error: 'O público mudou. Confira novamente antes de enviar.' });
    }
    try { webpush.setVapidDetails(subject, publicKey, privateKey); }
    catch { return reply(503, { error: 'Configuração VAPID inválida.' }); }
    const { data: dispatchId, error: reserveError } = await admin.rpc('reservar_teste_push_coletivo', {
      p_gestor_id: user.id, p_total: count,
    });
    if (reserveError) return reply(503, { error: 'Não foi possível reservar o teste coletivo.' });
    if (!dispatchId) return reply(429, { error: 'Já houve teste coletivo nas últimas 24 horas.' });

    const summary = await processCollective(audience.subscriptions, {
      getActive: async ids => {
        const { data, error } = await admin.from('push_inscricoes')
          .select('id,user_id,endpoint,p256dh,auth_secret').in('id', ids);
        if (error || !data) throw new Error('Falha ao conferir inscrições.');
        return data;
      },
      eligibleRoles,
      senderAuthorized: async () => {
        const { data, error } = await admin.from('perfis').select('papel')
          .eq('user_id', user.id).maybeSingle();
        if (error) throw new Error('Falha ao conferir gestor.');
        return data?.papel === 'gestor';
      },
      send: async row => {
        try {
          const response = await webpush.sendNotification({
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth_secret },
          }, JSON.stringify({ title: COLLECTIVE_TITLE, body: COLLECTIVE_BODY,
            url: './admin/notificacoes/', tag: 'push-teste-coletivo' }),
          { TTL: 60, contentEncoding: 'aes128gcm', timeout: 5000 });
          return response.statusCode;
        } catch (error) {
          return typeof error === 'object' && error !== null && 'statusCode' in error &&
            typeof error.statusCode === 'number' ? error.statusCode : null;
        }
      },
      audit: async (row, state, status) => {
        const { error } = await admin.from('push_entregas').insert({
          user_id: row.user_id, inscricao_id: row.id, titulo: COLLECTIVE_TITLE,
          estado: state, http_status: status,
        });
        return !error;
      },
      removeExpired: async row => {
        const { error } = await admin.from('push_inscricoes')
          .delete().eq('id', row.id).eq('user_id', row.user_id);
        return !error;
      },
    });
    const { error: finishError } = await admin.from('push_disparos_coletivos').update({
      concluido_em: new Date().toISOString(),
      estado: summary.incomplete || summary.skipped ? 'parcial' : 'concluido',
      aceitos: summary.accepted, falhos: summary.failed, expirados: summary.expired,
    }).eq('id', dispatchId);
    if (finishError) return reply(503, { error: 'Teste encerrado, mas o resumo não pôde ser salvo.' });
    return reply(200, { ...summary,
      message: 'Aceitação pelo serviço de Push não garante exibição no dispositivo.' });
  }
  if (action !== null) return reply(400, { error: 'Ação inválida.' });
  if (!profile.push_habilitado) return reply(403, { error: 'Recebimento bloqueado.' });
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
