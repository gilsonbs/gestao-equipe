import { createClient } from 'npm:@supabase/supabase-js@2';
import { recipientEmail, strongPassword, validUuid } from './validation.ts';

const allowedOrigin = Deno.env.get('PUSH_ALLOWED_ORIGIN');
const cors = {
  'Access-Control-Allow-Origin': allowedOrigin ?? '',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
};
function reply(status: number, body: object): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

Deno.serve(async req => {
  if (!allowedOrigin || req.headers.get('origin') !== allowedOrigin) return reply(403, { error: 'Origem não autorizada.' });
  if (req.method === 'OPTIONS') return reply(204, {});
  if (req.method !== 'POST') return reply(405, { error: 'Método inválido.' });
  const token = /^Bearer (.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'Sessão necessária.' });
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return reply(503, { error: 'Serviço indisponível.' });

  const auth = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: { user }, error: authError } = await auth.auth.getUser(token);
  if (authError || !user) return reply(401, { error: 'Sessão inválida.' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: manager, error: roleError } = await admin.from('perfis').select('papel')
    .eq('user_id', user.id).maybeSingle();
  if (roleError) return reply(503, { error: 'Não foi possível conferir o acesso.' });
  if (manager?.papel !== 'gestor') return reply(403, { error: 'Apenas gestores podem administrar contas.' });

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 4096) return reply(413, { error: 'Pedido muito grande.' });
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch { return reply(400, { error: 'Pedido inválido.' }); }

  if (body.action === 'create') {
    const email = recipientEmail(body.code);
    if (!validUuid(body.funcionarioId) || !email || !strongPassword(body.password) ||
      typeof body.enabled !== 'boolean') return reply(400, { error: 'Dados da conta inválidos.' });
    const { data: employee, error: employeeError } = await admin.from('funcionarios')
      .select('id,nome,ativo').eq('id', body.funcionarioId).maybeSingle();
    if (employeeError) return reply(503, { error: 'Não foi possível conferir o funcionário.' });
    if (!employee || !employee.ativo) return reply(404, { error: 'Funcionário ativo não encontrado.' });
    const { data: linked, error: linkedError } = await admin.from('perfis').select('user_id')
      .eq('funcionario_id', employee.id).limit(1);
    if (linkedError) return reply(503, { error: 'Não foi possível conferir a conta.' });
    if (linked?.length) return reply(409, { error: 'Este funcionário já possui uma conta.' });

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password: body.password, email_confirm: true,
    });
    if (createError || !created.user) return reply(409, { error: 'Não foi possível criar a conta. Confira se o código já está em uso ou se o Supabase aceita o identificador interno.' });
    const { data: linkedProfile, error: linkError } = await admin.from('perfis').update({
      papel: 'assinante', funcionario_id: employee.id, codigo_login: body.code,
      nome: employee.nome, push_habilitado: body.enabled,
    }).eq('user_id', created.user.id).eq('papel', 'assinante').select('user_id').maybeSingle();
    if (linkError || !linkedProfile) {
      await admin.auth.admin.deleteUser(created.user.id);
      return reply(503, { error: 'A conta não pôde ser vinculada ao funcionário.' });
    }
    return reply(201, { created: true });
  }

  if (body.action === 'set-enabled' || body.action === 'reset-password') {
    if (!validUuid(body.userId)) return reply(400, { error: 'Conta inválida.' });
    const { data: target, error: targetError } = await admin.from('perfis')
      .select('user_id,papel,funcionario_id').eq('user_id', body.userId).maybeSingle();
    if (targetError) return reply(503, { error: 'Não foi possível conferir a conta.' });
    if (target?.papel !== 'assinante' || !target.funcionario_id) return reply(404, { error: 'Conta de destinatário não encontrada.' });
    if (body.action === 'set-enabled') {
      if (typeof body.enabled !== 'boolean') return reply(400, { error: 'Estado inválido.' });
      if (body.enabled) {
        const { data: employee, error: employeeError } = await admin.from('funcionarios')
          .select('ativo').eq('id', target.funcionario_id).maybeSingle();
        if (employeeError) return reply(503, { error: 'Não foi possível conferir o funcionário.' });
        if (!employee?.ativo) return reply(409, { error: 'Funcionário inativo não pode receber testes.' });
      }
      const { data: updated, error } = await admin.from('perfis').update({ push_habilitado: body.enabled })
        .eq('user_id', target.user_id).eq('papel', 'assinante').select('user_id').maybeSingle();
      if (error || !updated) return reply(503, { error: 'Não foi possível atualizar o recebimento.' });
      return reply(200, { enabled: body.enabled });
    }
    if (!strongPassword(body.password)) return reply(400, { error: 'Use uma senha de 12 a 128 caracteres.' });
    const { error } = await admin.auth.admin.updateUserById(target.user_id, { password: body.password });
    if (error) return reply(503, { error: 'Não foi possível redefinir a senha.' });
    return reply(200, { changed: true });
  }
  return reply(400, { error: 'Ação inválida.' });
});
