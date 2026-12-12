/**
 * Document catalogue categories (requirements §7).
 *
 * Free-text categories were the gap: HR, medical and finance documents
 * had no dedicated type. These are fixed *catalogue* labels (not school
 * policy) so reports, retention rules and expiry alerts can group by
 * category reliably.
 */

export interface DocumentCategoryGroup {
  group: string
  label: string
  categories: string[]
}

export const DOCUMENT_CATEGORY_GROUPS: DocumentCategoryGroup[] = [
  {
    group: 'admissions',
    label: 'Admissions',
    categories: [
      'Admission form',
      'Birth certificate',
      'Previous report card / transcript',
      'Transfer certificate',
      'Passport photograph',
    ],
  },
  {
    group: 'staff',
    label: 'Staff & HR',
    categories: [
      'Employment contract',
      'Job description',
      'Teaching certificate',
      'Reference letter',
      'Disciplinary letter',
      'Training certificate',
      'Leave record',
      'Performance review',
      'Payroll and salary schedule',
      'Tax and pension record',
    ],
  },
  {
    group: 'medical',
    label: 'Medical',
    categories: [
      'Immunisation record',
      'Medical history',
      'Allergy and medication plan',
      'Emergency treatment consent',
      'Clinic visit note',
    ],
  },
  {
    group: 'finance',
    label: 'Finance',
    categories: [
      'Fee schedule',
      'Invoice and receipt batch',
      'Budget',
      'Audit report',
      'Bank mandate',
      'Vendor contract',
    ],
  },
  {
    group: 'policies',
    label: 'Policies',
    categories: ['Safeguarding policy', 'Health and safety policy', 'Data protection policy'],
  },
  {
    group: 'incidents',
    label: 'Incidents',
    categories: ['Incident report', 'Investigation file', 'Insurance claim'],
  },
  {
    group: 'resources',
    label: 'Resources',
    categories: ['Scheme of work', 'Lesson resource', 'Examination paper'],
  },
]

/** Flat list for `<select>` inputs. */
export const DOCUMENT_CATEGORIES: string[] = DOCUMENT_CATEGORY_GROUPS.flatMap(
  (g) => g.categories,
)

/** Days before expiry at which the scheduled job alerts the uploader. */
export const DOCUMENT_EXPIRY_WARNING_DAYS = 30
