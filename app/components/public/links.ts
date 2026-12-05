/**
 * Public site navigation data (brief §5). Shared by SiteHeader and
 * SiteFooter. Routes land with Phase 18's public pages; the shell is
 * dormant until a page applies `layout: 'public'`.
 *
 * Pay Fees deep-links to the parent fees page; the global route guard
 * sends anonymous visitors through login and back to the fees page.
 */

export interface PublicLink {
  label: string
  to: string
}

/** Main public navigation, in brief §5 order. */
export const publicNavLinks: PublicLink[] = [
  { label: 'Home', to: '/' },
  { label: 'About', to: '/about' },
  { label: 'Academics', to: '/academics' },
  { label: 'Admissions', to: '/admissions' },
  { label: 'Fees', to: '/fees' },
  { label: 'News', to: '/news' },
  { label: 'Gallery', to: '/gallery' },
  { label: 'Contact', to: '/contact' },
]

/** Portal entry points surfaced as public actions. */
export const publicActions: PublicLink[] = [
  { label: 'Apply Now', to: '/admissions' },
  { label: 'Pay Fees', to: '/portal/parent/fees' },
  { label: 'Check Results', to: '/results/checker' },
  { label: 'Portal Login', to: '/auth/login' },
]
