export const validUuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
export const validBrazilMobile = (value: unknown): value is string => typeof value === 'string' &&
  /^\+55[1-9][0-9]9[0-9]{8}$/.test(value);
export const strongPassword = (value: unknown): value is string => typeof value === 'string' &&
  value.length >= 12 && value.length <= 128 && !/[\u0000-\u001f]/.test(value);
