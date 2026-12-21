/**
 * Display label for a class level.
 *
 * `classes.level` is free text set by staff, and seed/legacy data often
 * stores short lowercase codes ("jss", "ss"). Public pages must never
 * show those raw codes, so known codes map to their full names and any
 * other value is title-cased. Already well-formed values pass through
 * unchanged (only the first letter of each word is raised).
 */
const KNOWN_LEVELS: Record<string, string> = {
  creche: 'Crèche',
  'crèche': 'Crèche',
  nursery: 'Nursery',
  primary: 'Primary',
  jss: 'Junior Secondary (JSS)',
  ss: 'Senior Secondary (SS)',
  sss: 'Senior Secondary (SSS)',
}

export function formatLevelLabel(level: string | null | undefined): string | null {
  const trimmed = level?.trim()
  if (!trimmed) return null
  const known = KNOWN_LEVELS[trimmed.toLowerCase()]
  if (known) return known
  return trimmed.replace(/(^|\s)(\p{Ll})/gu, (_, space: string, ch: string) => space + ch.toUpperCase())
}
