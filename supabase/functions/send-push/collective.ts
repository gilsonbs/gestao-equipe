export const COLLECTIVE_TITLE = 'Teste coletivo de notificações';
export const COLLECTIVE_BODY = 'Esta é uma mensagem de teste do Gestão de Equipe.';
export const MAX_RECIPIENTS = 100;
export const PAGE_SIZE = 50;
export const MAX_SCANNED = 500;

export type PushSubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth_secret: string;
};

export type Audience = {
  subscriptions: PushSubscriptionRow[];
  scanned: number;
  tooMany: boolean;
};

/** Keyset pagination avoids offset drift when subscriptions are removed. */
export async function collectManagerSubscriptions(
  pageAfter: (id: string | null, size: number) => Promise<PushSubscriptionRow[]>,
  managerIds: (userIds: string[]) => Promise<Set<string>>,
): Promise<Audience> {
  const subscriptions: PushSubscriptionRow[] = [];
  let cursor: string | null = null;
  let scanned = 0;
  while (scanned < MAX_SCANNED) {
    const page = await pageAfter(cursor, PAGE_SIZE);
    if (page.length > PAGE_SIZE) throw new Error('Página de inscrições inválida.');
    if (!page.length) return { subscriptions, scanned, tooMany: false };
    if (cursor && page[0].id <= cursor) throw new Error('Paginação de inscrições inválida.');
    for (let i = 1; i < page.length; i++) {
      if (page[i].id <= page[i - 1].id) throw new Error('Ordem de inscrições inválida.');
    }
    cursor = page[page.length - 1].id;
    scanned += page.length;
    const managers = await managerIds([...new Set(page.map(row => row.user_id))]);
    for (const row of page) {
      if (managers.has(row.user_id)) subscriptions.push(row);
      if (subscriptions.length > MAX_RECIPIENTS) return { subscriptions: [], scanned, tooMany: true };
    }
    if (page.length < PAGE_SIZE) return { subscriptions, scanned, tooMany: false };
  }
  // A full final page could have a successor. Refuse instead of sending to a partial audience.
  return { subscriptions: [], scanned, tooMany: true };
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
    managerIds: (userIds: string[]) => Promise<Set<string>>;
    send: (row: PushSubscriptionRow) => Promise<number | null>;
    audit: (row: PushSubscriptionRow, state: State, status: number | null) => Promise<boolean>;
    removeExpired: (row: PushSubscriptionRow) => Promise<boolean>;
  },
): Promise<CollectiveSummary> {
  const summary: CollectiveSummary = { accepted: 0, failed: 0, expired: 0, skipped: 0, incomplete: false };
  for (let i = 0; i < audience.length; i += 5) {
    const ids = audience.slice(i, i + 5).map(row => row.id);
    let active: PushSubscriptionRow[];
    let managers: Set<string>;
    try {
      active = await services.getActive(ids);
      managers = await services.managerIds([...new Set(active.map(row => row.user_id))]);
    } catch { summary.incomplete = true; break; }
    const recipients = active.filter(row => ids.includes(row.id) && managers.has(row.user_id));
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
