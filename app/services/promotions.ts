/** Year-end promotion client API (Student lifecycle). */
import { api } from './api'
import type { PromotionRun } from '~/shared/schemas'
import type { PromotionCandidate, PromotionRunResult } from '~/shared/types'

export const promotionsApi = {
  candidates: (sessionId: string) =>
    api.get<{ session: { id: string; name: string }; students: PromotionCandidate[] }>(
      '/enrollments/promotions',
      { params: { sessionId } },
    ),
  run: (body: PromotionRun) =>
    api.post<PromotionRunResult>('/enrollments/promotions', body),
}
