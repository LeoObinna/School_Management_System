/**
 * Audience scope for family-facing content (README §21–22).
 *
 * Announcements and events carry an `audience`. Callers holding the
 * domain's staff permission see everything; every other account is
 * narrowed to the audiences it belongs to and never sees drafts.
 */
export type ContentAudience =
  | 'all'
  | 'staff'
  | 'teachers'
  | 'students'
  | 'parents'

export interface ContentViewer {
  isStaff: boolean
  teacherId: string | null
  studentId: string | null
  childCount: number
}

/**
 * Audiences a non-staff viewer may read. `null` means unrestricted and is
 * returned for staff so callers can skip the WHERE clause entirely.
 */
export function audiencesForViewer(
  viewer: ContentViewer,
): ContentAudience[] | null {
  if (viewer.isStaff) return null

  const audiences: ContentAudience[] = ['all']
  if (viewer.teacherId) {
    audiences.push('staff', 'teachers')
  } else if (viewer.studentId) {
    audiences.push('students')
  } else if (viewer.childCount > 0) {
    audiences.push('parents')
  }
  return audiences
}

/** True when a viewer's audience scope includes the row's audience. */
export function audienceAllows(
  audiences: readonly ContentAudience[] | null | undefined,
  audience: string,
): boolean {
  if (!audiences) return true
  return audiences.includes(audience as ContentAudience)
}
