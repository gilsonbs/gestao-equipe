/** Brazilian mobile number in E.164, accepted with or without the +55 prefix. */
export function normalizeBrazilMobile(value: string): string | null {
  if (!/^[+\d()\s-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  const local = digits.length === 13 && digits.startsWith('55') ? digits.slice(2) : digits;
  return /^[1-9][0-9]9[0-9]{8}$/.test(local) ? `+55${local}` : null;
}
