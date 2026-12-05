/**
 * SEO defaults for public website pages (Phase 18). Applies the school
 * name title template, absolute canonical/Open Graph/Twitter metadata and
 * site-wide EducationalOrganization + WebSite structured data.
 *
 * Absolute URLs are derived from the current request origin, so the same
 * code is correct on localhost, preview and production hosts.
 */
export function usePublicSeo(options: {
  title: string
  description: string
  path?: string
}) {
  const school = 'Victorious Children School'
  const fullTitle =
    options.title === school ? school : `${options.title} — ${school}`

  const requestUrl = useRequestURL()
  const origin = requestUrl.origin
  const canonical = new URL(options.path ?? requestUrl.pathname, origin).toString()
  const ogImage = `${origin}/og-image.jpg`
  const ogImageAlt =
    'Victorious Children School — Not to Equal, But to Excel. Ojodu, Lagos.'

  const schoolSchema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'EducationalOrganization',
        '@id': `${origin}/#school`,
        name: school,
        alternateName: 'VCS',
        slogan: 'Not to Equal, But to Excel',
        url: origin,
        logo: `${origin}/icon-512.png`,
        image: ogImage,
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Ojodu',
          addressRegion: 'Lagos',
          addressCountry: 'NG',
        },
        areaServed: {
          '@type': 'City',
          name: 'Lagos',
        },
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: origin,
        name: school,
        inLanguage: 'en-NG',
        publisher: { '@id': `${origin}/#school` },
      },
    ],
  }

  useHead({
    title: fullTitle,
    meta: [{ name: 'description', content: options.description }],
    link: [{ rel: 'canonical', href: canonical }],
    script: [
      {
        key: 'ld-json-school',
        type: 'application/ld+json',
        innerHTML: JSON.stringify(schoolSchema),
      },
    ],
  })

  useSeoMeta({
    ogTitle: fullTitle,
    ogDescription: options.description,
    ogType: 'website',
    ogSiteName: school,
    ogUrl: canonical,
    ogImage,
    ogImageAlt,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogLocale: 'en_NG',
    twitterCard: 'summary_large_image',
    twitterTitle: fullTitle,
    twitterDescription: options.description,
    twitterImage: ogImage,
    twitterImageAlt: ogImageAlt,
  })
}
