export const COLLECTIVE_TITLE = 'Teste coletivo de notificações';
export const COLLECTIVE_BODY = 'Esta é uma mensagem de teste do Gestão de Equipe.';
export const MAX_RECIPIENTS = 100;
export const PAGE_SIZE = 50;
export const MAX_SCANNED = 500;
export type EligibleRole = 'gestor' | 'operador' | 'assinante';
export type ProfileRow = { user_id: string; papel: string; funcionario_id: string | null;
  push_habilitado: boolean };

export function eligibleProfileRoles(rows: ProfileRow[], activeEmployees: Set<string>): Map<string, EligibleRole> {
  const roles = new Map<string, EligibleRole>();
  for (const row of rows) {
    if (!row.push_habilitado) continue;
    if (row.papel === 'gestor' || row.papel === 'operador') roles.set(row.user_id, row.papel);
    if (row.papel === 'assinante' && row.funcionario_id && activeEmployees.has(row.funcionario_id)) {
      roles.set(row.user_id, 'assinante');
    }
  }
  return roles;
}

export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth_secret: string;
};

export type Audience = {
  subscriptions: PushSubscriptionRow[];
  managers: number;
  operators: number;
  subscribers: number;
  scanned: number;
  tooMany: boolean;
};

/** Keyset pagination avoids offset drift when subscriptions are removed. */
export async function collectEligibleSubscriptions(
  pageAfter: (id: string | null, size: number) => Promise<PushSubscriptionRow[]>,
  eligibleRoles: (userIds: string[]) => Promise<Map<string, EligibleRole>>,
): Promise<Audience> {
  const subscriptions: PushSubscriptionRow[] = [];
  let cursor: string | null = null;
  let scanned = 0;
  let managers = 0;
  let operators = 0;
  let subscribers = 0;
  while (scanned < MAX_SCANNED) {
    const page = await pageAfter(cursor, PAGE_SIZE);
    if (page.length > PAGE_SIZE) throw new Error('Página de inscrições inválida.');
    if (!page.length) return { subscriptions, managers, operators, subscribers, scanned, tooMany: false };
    if (cursor && page[0].id <= cursor) throw new Error('Paginação de inscrições inválida.');
    for (let i = 1; i < page.length; i++) {
      if (page[i].id <= page[i - 1].id) throw new Error('Ordem de inscrições inválida.');
    }
    cursor = page[page.length - 1].id;
    scanned += page.length;
    const roles = await eligibleRoles([...new Set(page.map(row => row.user_id))]);
    for (const row of page) {
      const role = roles.get(row.user_id);
      if (role === 'gestor') { subscriptions.push(row); managers++; }
      if (role === 'operador') { subscriptions.push(row); operators++; }
      if (role === 'assinante') { subscriptions.push(row); subscribers++; }
      if (subscriptions.length > MAX_RECIPIENTS) {
        return { subscriptions: [], managers: 0, operators: 0, subscribers: 0, scanned, tooMany: true };
      }
    }
    if (page.length < PAGE_SIZE) return { subscriptions, managers, operators, subscribers, scanned, tooMany: false };
  }
  // A full final page could have a successor. Refuse instead of sending to a partial audience.
  return { subscriptions: [], managers: 0, operators: 0, subscribers: 0, scanned, tooMany: true };
}

export function validExpectedCount(value: unknown): value is number {
  return Number.isInteger(value) && typeof value === 'number' && value > 0 && value <= MAX_RECIPIENTS;
}
import { deliveryState, validPushEndpoint } from './security.ts';


type State = ReturnType<typeof deliveryState>;
export type CollectiveSummary = {
  accepted: number;
  failed: number;
  expired: number;
  skipped: number;
  incomplete: boolean;
};

export async function processCollective(
  audience: PushSubscriptionRow[],
  services: {
    getActive: (ids: string[]) => Promise<PushSubscriptionRow[]>;
    eligibleRoles: (userIds: string[]) => Promise<Map<string, EligibleRole>>;
    senderAuthorized: () => Promise<boolean>;
    send: (row: PushSubscriptionRow) => Promise<number | null>;
    audit: (row: PushSubscriptionRow, state: State, status: number | null) => Promise<boolean>;
    removeExpired: (row: PushSubscriptionRow) => Promise<boolean>;
  },
): Promise<CollectiveSummary> {
  const summary: CollectiveSummary = { accepted: 0, failed: 0, expired: 0, skipped: 0, incomplete: false };
  for (let i = 0; i < audience.length; i += 5) {
    const ids = audience.slice(i, i + 5).map(row => row.id);
    let active: PushSubscriptionRow[];
    let roles: Map<string, EligibleRole>;
    try {
      if (!await services.senderAuthorized()) { summary.incomplete = true; break; }
      active = await services.getActive(ids);
      roles = await services.eligibleRoles([...new Set(active.map(row => row.user_id))]);
    } catch { summary.incomplete = true; break; }
    const recipients = active.filter(row => ids.includes(row.id) && roles.has(row.user_id));
    summary.skipped += ids.length - recipients.length;
    const results = await Promise.all(recipients.map(async row => {
      let status: number | null = null;
      if (validPushEndpoint(row.endpoint)) {
        try { status = await services.send(row); } catch { status = null; }
      }
      const state = deliveryState(status);
      let audited = false;
      try { audited = await services.audit(row, state, status); } catch { /* fail closed */ }
      if (!audited) return { state, incomplete: true };
      let removed = true;
      if (state === 'expirado') {
        try { removed = await services.removeExpired(row); } catch { removed = false; }
      }
      return { state, incomplete: !removed };
    }));
    for (const result of results) {
      if (result.state === 'aceito') summary.accepted++;
      else if (result.state === 'expirado') summary.expired++;
      else summary.failed++;
      if (result.incomplete) summary.incomplete = true;
    }
    if (summary.incomplete) break;
  }
  return summary;
}
