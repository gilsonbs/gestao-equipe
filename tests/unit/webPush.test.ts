import { describe, expect, it } from 'vitest';
import { deliveryState, validPushEndpoint } from '../../supabase/functions/send-push/security';

describe('Web Push: destinos de envio', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc_123:xyz',
    'https://updates.push.services.mozilla.com/wpush/v2/abc_123',
    'https://web.push.apple.com/Qabc_123',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc%2F123%3D',
  ])('aceita endpoint de provedor conhecido: %s', endpoint => {
    expect(validPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://127.0.0.1/fcm/send/abc',
    'https://localhost/fcm/send/abc',
    'https://fcm.googleapis.com.evil.test/fcm/send/abc',
    'https://user:pass@fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://fcm.googleapis.com/fcm/send/abc?redirect=http://localhost',
    'https://fcm.googleapis.com/fcm/send/../admin',
    'https://fcm.googleapis.com/fcm/send/abc#fragment',
    'https://web.push.apple.com/Qabc%2f..',
    'http://wns2-bl2p.notify.windows.com/w/?token=abc',
    'https://wns2-bl2p.notify.windows.com.evil.test/w/?token=abc',
    'https://wns2-bl2p.notify.windows.com/other/?token=abc',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc&redirect=http://localhost',
    'https://wns2-bl2p.notify.windows.com/w/?token=',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc%ZZ',
    'https://user:pass@wns2-bl2p.notify.windows.com/w/?token=abc',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc#fragment',
  ])('bloqueia endpoint inseguro: %s', endpoint => {
    expect(validPushEndpoint(endpoint)).toBe(false);
  });
});

describe('Web Push: resultado', () => {
  it('marca 404 e 410 como expirado', () => {
    expect(deliveryState(404)).toBe('expirado');
    expect(deliveryState(410)).toBe('expirado');
  });
  it('distingue aceitação e falha', () => {
    expect(deliveryState(201)).toBe('aceito');
    expect(deliveryState(429)).toBe('falhou');
    expect(deliveryState(null)).toBe('falhou');
  });
});
