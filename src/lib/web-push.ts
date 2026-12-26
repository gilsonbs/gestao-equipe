import { supabase } from './supabase';

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext &&
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

async function requirePushAccount() {
  const { data, error } = await supabase.rpc('tem_conta_push');
  if (error || data !== true) throw new Error('É preciso ter uma conta ativa para gerenciar notificações.');
}

async function requirePushPermission() {
  const { data, error } = await supabase.rpc('pode_inscrever_push');
  if (error || data !== true) throw new Error('O recebimento ainda não foi liberado pelo gestor.');
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const scope = new URL(import.meta.env.BASE_URL, location.origin).href;
  const reg = await navigator.serviceWorker.getRegistration(scope);
  if (!reg?.active || reg.scope !== scope) throw new Error('Reabra o aplicativo para ativar o service worker.');
  return reg;
}

// Call directly from a user gesture, especially on iOS.
export async function enablePush(publicKey: string): Promise<void> {
  if (!pushSupported()) throw new Error('Notificações não disponíveis neste navegador.');
  await requirePushPermission();
  const key = decodeKey(publicKey);
  if (key.length !== 65 || key[0] !== 4) throw new Error('Chave VAPID inválida.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Permissão de notificações não concedida.');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  const created = !sub;
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('Inscrição incompleta.');
    const { data: existing, error: readError } = await supabase.from('push_inscricoes')
      .select('id').eq('endpoint', json.endpoint).maybeSingle();
    if (readError) throw readError;
    if (!existing) {
      const { error } = await supabase.from('push_inscricoes').insert({
        endpoint: json.endpoint, p256dh: json.keys.p256dh, auth_secret: json.keys.auth,
      });
      if (error?.code === '23505') throw new Error('Este navegador já está vinculado a outra conta. Entre com a conta que o ativou para desativar.');
      if (error) throw error;
    }
  } catch (error) {
    if (created) await sub.unsubscribe().catch(() => false);
    throw error;
  }
}

export async function disablePush(): Promise<void> {
  await requirePushAccount();
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  const { data: owned, error: readError } = await supabase.from('push_inscricoes')
    .select('id').eq('endpoint', sub.endpoint).maybeSingle();
  if (readError) throw readError;
  if (!owned) throw new Error('Este dispositivo não está inscrito nesta conta.');
  const { error } = await supabase.from('push_inscricoes').delete().eq('id', owned.id);
  if (error) throw error;
  if (!await sub.unsubscribe()) throw new Error('Não foi possível cancelar a inscrição local.');
}
