import { describe, expect, it } from 'vitest'
import {
  formatPhone,
  isPlaceholderEmail,
  looksLikePhone,
  maskPhone,
  normalizePhone,
  placeholderEmailForPhone,
  visibleEmail,
} from '../phone'

describe('normalizePhone', () => {
  it.each([
    ['08031234567', '+2348031234567'],
    ['0803 123 4567', '+2348031234567'],
    ['2348031234567', '+2348031234567'],
    ['+234 803 123 4567', '+2348031234567'],
    ['+234-803-123-4567', '+2348031234567'],
    ['8031234567', '+2348031234567'],
    ['07061234567', '+2347061234567'],
    ['+447911123456', '+447911123456'],
  ])('converts %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected)
  })

  it.each(['', '123', '0103 123 4567', 'abc08031234567', '+0123456789', '080312345678'])(
    'rejects %s',
    (input) => {
      expect(normalizePhone(input)).toBeNull()
    },
  )
})

describe('identifiers and placeholders', () => {
  it('tells phones from emails', () => {
    expect(looksLikePhone('0803 123 4567')).toBe(true)
    expect(looksLikePhone('parent@example.com')).toBe(false)
  })

  it('makes a hidden, undeliverable email for phone-only accounts', () => {
    const email = placeholderEmailForPhone('+2348031234567')
    expect(email).toBe('phone-2348031234567@no-email.invalid')
    expect(isPlaceholderEmail(email)).toBe(true)
    expect(visibleEmail(email)).toBeNull()
    expect(visibleEmail('a@b.com')).toBe('a@b.com')
  })

  it('formats and masks for display', () => {
    expect(formatPhone('+2348031234567')).toBe('+234 803 123 4567')
    expect(maskPhone('+2348031234567')).toBe('…4567')
  })
})
