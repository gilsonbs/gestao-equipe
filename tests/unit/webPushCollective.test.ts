import { describe, expect, it } from 'vitest';
import {
  COLLECTIVE_BODY, COLLECTIVE_TITLE, MAX_RECIPIENTS, PAGE_SIZE,
  collectEligibleSubscriptions, eligibleProfileRoles, processCollective, validExpectedCount,
  type EligibleRole, type PushSubscriptionRow,
} from '../../supabase/functions/send-push/collective';

function row(n: number, user_id = 'gestor'): PushSubscriptionRow {
  return {
    id: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
    user_id, endpoint: 'https://fcm.googleapis.com/fcm/send/test',
    p256dh: 'A'.repeat(87), auth_secret: 'B'.repeat(22),
  };
}

function source(rows: PushSubscriptionRow[]) {
  const cursors: Array<string | null> = [];
  const pageAfter = async (cursor: string | null, size: number) => {
    cursors.push(cursor);
    return rows.filter(item => !cursor || item.id > cursor).slice(0, size);
  };
  return { pageAfter, cursors };
}

describe('teste coletivo de Web Push, sem rede', () => {
  const roles = (ids: string[]) => new Map(ids
    .filter(id => id === 'gestor' || id === 'operador' || id === 'assinante')
    .map(id => [id, id as EligibleRole]));

  it('usa páginas ordenadas e inclui gestores e operadores com perfil atual', async () => {
    const rows = Array.from({ length: 75 }, (_, i) => row(i + 1, i % 3 ? 'gestor' : 'operador'));
    const { pageAfter, cursors } = source(rows);
    const audience = await collectEligibleSubscriptions(pageAfter, async ids => roles(ids));
    expect(audience.scanned).toBe(75);
    expect(audience.subscriptions).toHaveLength(75);
    expect(audience.managers).toBe(50);
    expect(audience.operators).toBe(25);
    expect(audience.subscribers).toBe(0);
    expect(cursors).toEqual([null, rows[PAGE_SIZE - 1].id]);
  });

  it('inclui apenas contas liberadas e funcionários ativos', () => {
    const rows = [
      { user_id: 'gestor', papel: 'gestor', funcionario_id: null, push_habilitado: true },
      { user_id: 'liberado', papel: 'assinante', funcionario_id: 'f1', push_habilitado: true },
      { user_id: 'bloqueado', papel: 'assinante', funcionario_id: 'f2', push_habilitado: false },
      { user_id: 'inativo', papel: 'assinante', funcionario_id: 'f3', push_habilitado: true },
      { user_id: 'sem-vinculo', papel: 'assinante', funcionario_id: null, push_habilitado: true },
    ];
    expect([...eligibleProfileRoles(rows, new Set(['f1', 'f2'])).entries()])
      .toEqual([['gestor', 'gestor'], ['liberado', 'assinante']]);
  });

  it('conta dispositivos de destinatários na prévia', async () => {
    const { pageAfter } = source([row(1, 'assinante'), row(2, 'assinante')]);
    const audience = await collectEligibleSubscriptions(pageAfter, async ids => roles(ids));
    expect(audience.subscribers).toBe(2);
    expect(audience.subscriptions).toHaveLength(2);
  });

  it('não permite enviar para público truncado pelo limite de destinatários', async () => {
    const { pageAfter } = source(Array.from({ length: MAX_RECIPIENTS + 1 }, (_, i) => row(i + 1)));
    const audience = await collectEligibleSubscriptions(pageAfter, async ids => roles(ids));
    expect(audience.tooMany).toBe(true);
    expect(audience.subscriptions).toEqual([]);
  });

  it('recusa varredura inconclusiva de inscrições de contas sem perfil', async () => {
    const { pageAfter } = source(Array.from({ length: 501 }, (_, i) => row(i + 1, 'revogado')));
    const audience = await collectEligibleSubscriptions(pageAfter, async ids => roles(ids));
    expect(audience.tooMany).toBe(true);
    expect(audience.scanned).toBe(500);
  });

  it('recusa página fora de ordem e confirmação com total inválido', async () => {
    await expect(collectEligibleSubscriptions(async () => [row(2), row(1)], async ids => roles(ids)))
      .rejects.toThrow('Ordem');
    expect(validExpectedCount(1)).toBe(true);
    expect(validExpectedCount(MAX_RECIPIENTS)).toBe(true);
    for (const value of [0, 101, 1.5, '2', null, undefined]) {
      expect(validExpectedCount(value)).toBe(false);
    }
  });

  it('mantém título e corpo fixos', () => {
    expect(COLLECTIVE_TITLE).toBe('Teste coletivo de notificações');
    expect(COLLECTIVE_BODY).toBe('Esta é uma mensagem de teste do Gestão de Equipe.');
  });

  it('reconfere consentimento e papel, registra falhas e remove inscrição expirada', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(i + 1));
    rows[3].endpoint = 'https://localhost/private';
    rows[6].user_id = 'operador';
    const sent: string[] = [];
    const audited: Array<{ id: string; state: string; status: number | null }> = [];
    const removed: string[] = [];
    const result = await processCollective(rows, {
      getActive: async ids => rows.filter(item => ids.includes(item.id) && item !== rows[2]),
      eligibleRoles: async () => roles(['gestor']),
      senderAuthorized: async () => true,
      send: async item => {
        sent.push(item.id);
        return item === rows[1] ? 410 : item === rows[4] ? 503 : 201;
      },
      audit: async (item, state, status) => {
        audited.push({ id: item.id, state, status });
        return true;
      },
      removeExpired: async item => { removed.push(item.id); return true; },
    });
    expect(result).toEqual({ accepted: 2, failed: 2, expired: 1, skipped: 2, incomplete: false });
    expect(sent).not.toContain(rows[2].id);
    expect(sent).not.toContain(rows[3].id);
    expect(sent).not.toContain(rows[6].id);
    expect(audited.find(item => item.id === rows[3].id)).toMatchObject({ state: 'falhou', status: null });
    expect(removed).toEqual([rows[1].id]);
  });

  it('interrompe grupos restantes quando a auditoria falha', async () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(i + 1));
    const sent: string[] = [];
    const result = await processCollective(rows, {
      getActive: async ids => rows.filter(item => ids.includes(item.id)),
      eligibleRoles: async () => roles(['gestor']),
      senderAuthorized: async () => true,
      send: async item => { sent.push(item.id); return 201; },
      audit: async item => item !== rows[0],
      removeExpired: async () => true,
    });
    expect(result.incomplete).toBe(true);
    expect(sent).toHaveLength(5);
    expect(sent).not.toContain(rows[5].id);
  });

  it('inclui operador inscrito e interrompe se o emissor perde papel de gestor', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(i + 1, 'operador'));
    const sent: string[] = [];
    let checked = 0;
    const result = await processCollective(rows, {
      getActive: async ids => rows.filter(item => ids.includes(item.id)),
      eligibleRoles: async ids => roles(ids),
      senderAuthorized: async () => ++checked === 1,
      send: async item => { sent.push(item.id); return 201; },
      audit: async () => true,
      removeExpired: async () => true,
    });
    expect(sent).toHaveLength(5);
    expect(result).toEqual({ accepted: 5, failed: 0, expired: 0, skipped: 0, incomplete: true });
  });

  it('ignora grupo seguinte quando o gestor bloqueia o destinatário', async () => {
    const rows = Array.from({ length: 6 }, (_, i) => row(i + 1, 'assinante'));
    let checks = 0;
    const sent: string[] = [];
    const result = await processCollective(rows, {
      getActive: async ids => rows.filter(item => ids.includes(item.id)),
      eligibleRoles: async () => ++checks === 1 ? roles(['assinante']) : new Map(),
      senderAuthorized: async () => true,
      send: async item => { sent.push(item.id); return 201; },
      audit: async () => true,
      removeExpired: async () => true,
    });
    expect(sent).toHaveLength(5);
    expect(result).toEqual({ accepted: 5, failed: 0, expired: 0, skipped: 1, incomplete: false });
  });
});
