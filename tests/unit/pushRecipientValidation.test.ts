import { describe, expect, it } from 'vitest';
import { recipientEmail, strongPassword, validBrazilMobile, validRecipientCode, validUuid } from '../../supabase/functions/manage-push-recipients/validation';

describe('cadastro restrito de destinatários', () => {
  it('aceita só celular brasileiro normalizado, não códigos inventados', () => {
    expect(validBrazilMobile('+5511999999999')).toBe(true);
    for (const value of ['11999999999', '+551199999999', '+5500999999999', '+15551234567']) {
      expect(validBrazilMobile(value)).toBe(false);
    }
  });
  it('restringe IDs e senhas recebidos pelo backend', () => {
    expect(validUuid('00000000-0000-0000-0000-000000000001')).toBe(true);
    expect(validUuid('1')).toBe(false);
    expect(strongPassword('senha comprida 123')).toBe(true);
    expect(strongPassword('curta')).toBe(false);
    expect(strongPassword('senha\ncom controle')).toBe(false);
  });
  it('aceita códigos numéricos variáveis e gera um identificador interno estável', () => {
    expect(validRecipientCode('0042')).toBe(true);
    expect(validRecipientCode('123456789012')).toBe(true);
    expect(recipientEmail('0042')).toBe('destinatario-0042@gestao-equipe.invalid');
    for (const code of ['123', '1234567890123', '12 34', '123a', '+5511999999999', '']) {
      expect(validRecipientCode(code)).toBe(false);
      expect(recipientEmail(code)).toBeNull();
    }
  });
});
