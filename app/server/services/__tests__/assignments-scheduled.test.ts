import { describe, expect, it, vi } from 'vitest'
import { publishDueAssignments } from '../assignments'
import type { SmsDb } from '../../utils/pagination'

function makeClient(dueIds: string[], claimCounts: number[]) {
  const limit = vi.fn().mockResolvedValue(dueIds.map((id) => ({ id })))
  const orderBy = vi.fn(() => ({ limit }))
  const where = vi.fn(() => ({ orderBy }))
  const from = vi.fn(() => ({ where }))
  const select = vi.fn(() => ({ from }))

  const returning = vi.fn()
  for (const count of claimCounts) {
    returning.mockResolvedValueOnce(
      Array.from({ length: count }, () => ({ id: 'claimed' })),
    )
  }
  const sets: Record<string, unknown>[] = []
  const update = vi.fn(() => ({
    set: (values: Record<string, unknown>) => {
      sets.push(values)
      return { where: () => ({ returning }) }
    },
  }))

  return {
    client: { select, update } as unknown as SmsDb,
    limit,
    update,
    sets,
  }
}

describe('publishDueAssignments', () => {
  it('does nothing when no scheduled assignment is due', async () => {
    const { client, update } = makeClient([], [])
    await expect(
      publishDueAssignments(client, '2026-12-05T12:00:00.000Z'),
    ).resolves.toEqual({ published: 0 })
    expect(update).not.toHaveBeenCalled()
  })

  it('publishes each claimed assignment at the supplied instant', async () => {
    const now = '2026-12-05T12:00:00.000Z'
    const { client, update, sets } = makeClient(['a-1', 'a-2'], [1, 1])
    await expect(publishDueAssignments(client, now)).resolves.toEqual({
      published: 2,
    })
    expect(update).toHaveBeenCalledTimes(2)
    expect(sets).toEqual([
      { status: 'published', publishedAt: now, updatedAt: now },
      { status: 'published', publishedAt: now, updatedAt: now },
    ])
  })

  it('skips rows already claimed by another run', async () => {
    const { client } = makeClient(['a-1'], [0])
    await expect(publishDueAssignments(client)).resolves.toEqual({
      published: 0,
    })
  })
})
