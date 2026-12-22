import { describe, expect, it } from 'vitest'
import { formatApiError } from '../errors'

describe('formatApiError', () => {
  it('reads field errors nested under the h3 response body', () => {
    const error = {
      data: {
        message: 'Validation failed.',
        data: { errors: { bankAccountNumber: ['Account number must be 10 digits (NUBAN)'] } },
      },
    }
    expect(formatApiError(error)).toBe('Account number must be 10 digits (NUBAN)')
  })

  it('still reads top-level field errors', () => {
    expect(formatApiError({ data: { errors: { name: ['Name is required'] } } })).toBe(
      'Name is required',
    )
  })

  it('falls back to the message, then the default', () => {
    expect(formatApiError({ data: { message: 'Family not found.' } })).toBe('Family not found.')
    expect(formatApiError(undefined)).toBe('Something went wrong. Please try again.')
  })
})
