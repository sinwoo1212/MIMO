import { usernameError } from './validation.ts';
// Reserved .invalid domain: these identifiers are never real mailboxes.
// Supabase Email confirmations must be disabled for this MVP username flow.
export function normalizeUsername(value: string) {
  const error = usernameError(value);
  if (error) throw new Error(error);
  return value.trim().toLowerCase();
}
export function usernameToEmail(value: string) {
  return `${normalizeUsername(value)}@login.mimo.invalid`;
}
