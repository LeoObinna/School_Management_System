import { formatPhone, visibleEmail } from '~/shared/utils/phone'

/**
 * How to show who an account is: its real email, or its phone number for
 * a phone-only account (whose stored email is a hidden placeholder).
 */
export function accountContact(
  user: { email?: string | null; phone?: string | null } | null | undefined,
): string {
  if (!user) return ''
  return visibleEmail(user.email) ?? formatPhone(user.phone) ?? ''
}
