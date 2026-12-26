import { describe, expect, it } from 'vitest';
import { normalizeBrazilMobile } from '../../src/lib/phone-auth';

describe('login por celular', () => {
  it.each(['(11) 99999-9999', '11999999999', '+55 11 99999-9999'])(
    'normaliza o celular real com DDD: %s', value => {
      expect(normalizeBrazilMobile(value)).toBe('+5511999999999');
    },
  );
  it.each(['1234', '0011999999999', '11399999999', '1199999999', '+15551234567', 'x11999999999'])(
    'recusa código ou telefone inválido: %s', value => {
      expect(normalizeBrazilMobile(value)).toBeNull();
    },
  );
});
