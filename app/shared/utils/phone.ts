/**
 * Phone numbers as sign-in identifiers.
 *
 * Most parents have a phone and WhatsApp but no email, so a phone number
 * can identify an account. Numbers are stored in one canonical form
 * (E.164, e.g. +2348031234567) so "0803 123 4567", "2348031234567" and
 * "+234 803 123 4567" all match the same account.
 */

const PLACEHOLDER_DOMAIN = 'no-email.invalid'

/**
 * Canonical E.164 form, or null when the input is not a usable number.
 * Nigerian local formats are converted; other numbers must start with +.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null
  const trimmed = input.trim()
  if (!/^[+0-9()\-\s.]+$/.test(trimmed)) return null
  const hasPlus = trimmed.startsWith('+')
  const digits = trimmed.replace(/\D/g, '')

  // Nigeria: +234 / 234 followed by 10 digits, a leading-0 11-digit local
  // number, or the 10-digit subscriber number alone.
  if (digits.startsWith('234') && digits.length === 13) {
    return /^234[789]/.test(digits) ? `+${digits}` : null
  }
  if (!hasPlus && digits.length === 11 && /^0[789]/.test(digits)) {
    return `+234${digits.slice(1)}`
  }
  if (!hasPlus && digits.length === 10 && /^[789]/.test(digits)) {
    return `+234${digits}`
  }
  if (hasPlus && digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) {
    return `+${digits}`
  }
  return null
}

/** True when a sign-in identifier is a phone number rather than an email. */
export function looksLikePhone(identifier: string): boolean {
  return !identifier.includes('@') && normalizePhone(identifier) !== null
}

/**
 * Internal address for an account that has only a phone number. Every
 * account row needs an email; the reserved `.invalid` domain can never
 * receive mail, and the address is hidden wherever emails are shown.
 */
export function placeholderEmailForPhone(phone: string): string {
  return `phone-${phone.replace(/\D/g, '')}@${PLACEHOLDER_DOMAIN}`
}

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase().endsWith(`@${PLACEHOLDER_DOMAIN}`))
}

/** The email to show people, or null for a phone-only account. */
export function visibleEmail(email: string | null | undefined): string | null {
  return email && !isPlaceholderEmail(email) ? email : null
}

/** "+234 803 123 4567" style for display; other numbers unchanged. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return ''
  const match = /^\+234(\d{3})(\d{3})(\d{4})$/.exec(phone)
  return match ? `+234 ${match[1]} ${match[2]} ${match[3]}` : phone
}

/** Last four digits only, for "we sent a code to …4567" messages. */
export function maskPhone(phone: string): string {
  return `…${phone.slice(-4)}`
}
