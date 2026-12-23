<script setup lang="ts">
/**
 * Public privacy policy (security audit, December 2026).
 *
 * Written for Nigeria's Data Protection Act 2023. The school holds
 * children's health, identity, family and payment details, and collects
 * personal data through the admission and contact forms, so it must say
 * what it collects, why, who sees it, how long it is kept and how to
 * exercise data rights. Contact details come from live school settings
 * (no invented facts). The school should review this text before launch.
 */
definePageMeta({ layout: 'public', public: true })

usePublicSeo({
  title: 'Privacy policy',
  description:
    'How Victorious Children School, Ojodu, Lagos collects, uses and protects personal information about pupils, families, staff and visitors.',
  path: '/privacy',
})

const { data: settings } = await usePublicSiteSettings()
const lastUpdated = '22 December 2026'
</script>

<template>
  <div>
    <section class="bg-surface-muted">
      <div class="mx-auto max-w-content px-5 py-16 md:px-6 md:py-20 xl:px-8">
        <VcsSectionHeader
          eyebrow="Privacy"
          title="Privacy policy"
          :description="`How we look after information about our pupils, families, staff and visitors. Last updated ${lastUpdated}.`"
        />
      </div>
    </section>

    <section class="mx-auto max-w-prose px-5 py-12 md:px-6 md:py-16">
      <div class="privacy space-y-8 text-body text-text-primary">
        <div>
          <h2>Who we are</h2>
          <p>
            Victorious Children School, Ojodu, Lagos ("the school", "we") runs crèche, nursery,
            primary and secondary classes. We are responsible for the personal information
            described here, and we handle it in line with the Nigeria Data Protection Act 2023.
          </p>
        </div>

        <div>
          <h2>What we collect</h2>
          <ul>
            <li><strong>Pupils:</strong> name, date of birth, gender, photo, class, admission number, attendance, results and report cards, state of origin, languages, previous school, NIN if given, and health details such as allergies, conditions and emergency contacts.</li>
            <li><strong>Parents and guardians:</strong> name, relationship to the pupil, phone and WhatsApp numbers, email, address, occupation, and who may collect the child from school.</li>
            <li><strong>Payments:</strong> bills, payments, receipts and balances. Card payments are handled by Paystack; we never see or store card numbers.</li>
            <li><strong>Staff:</strong> employment, contract, salary, bank, pension and next-of-kin details.</li>
            <li><strong>Visitors and applicants:</strong> what you send through the admission or contact forms.</li>
            <li><strong>Sign-in and safety:</strong> sign-in records, school gate entry and exit logs, and a record of changes made in the school system.</li>
          </ul>
        </div>

        <div>
          <h2>Why we use it</h2>
          <ul>
            <li>To admit, teach, assess and look after pupils, and to keep them safe, including on the school bus and at collection time.</li>
            <li>To bill fees, record payments and issue receipts.</li>
            <li>To keep parents informed by SMS, WhatsApp, email and the parent portal.</li>
            <li>To employ and pay staff.</li>
            <li>To meet our legal duties as a school and employer.</li>
          </ul>
          <p>
            We rely on our agreement with parents for schooling and fees, on our legal duties,
            and on consent where we ask for it, for example before photos appear in the gallery,
            on the website or on social media. You can withdraw consent at any time.
          </p>
        </div>

        <div>
          <h2>Children's information</h2>
          <p>
            Most of the people we hold information about are children. Their information is
            given to us by their parents or guardians, who act for them. Parents see their own
            children's records through the parent portal. Teachers see only the classes they
            teach, and health details are limited to the staff who need them.
          </p>
        </div>

        <div>
          <h2>Who we share it with</h2>
          <p>We do not sell personal information. We share it only where needed:</p>
          <ul>
            <li>Services that run the school system for us: hosting (Cloudflare), card payments (Paystack), SMS (Termii) and email.</li>
            <li>Examination bodies, government agencies and other schools, when a pupil sits external exams or transfers, or when the law requires it.</li>
            <li>Emergency services, if a child's safety is at risk.</li>
          </ul>
        </div>

        <div>
          <h2>How we protect it</h2>
          <p>
            The school system is only open to people with an account. Each person sees only what
            their role needs, staff with access to money and records sign in with a second step,
            and changes are logged.
          </p>
        </div>

        <div>
          <h2>How long we keep it</h2>
          <p>
            We keep pupil records while the child is at the school and for a period after they
            leave, so we can provide transcripts and references and meet our legal duties.
            Financial records are kept as long as tax and accounting rules require. Admission
            applications that do not lead to a place are deleted after the admission session.
          </p>
        </div>

        <div>
          <h2>Your rights</h2>
          <p>
            You may ask to see the information we hold about you or your child, ask us to
            correct it, object to some uses, ask us to delete it where we no longer need it, or
            withdraw consent. If you are unhappy with how we handle your information, you may
            complain to the Nigeria Data Protection Commission.
          </p>
        </div>

        <div>
          <h2>Contact us</h2>
          <p>
            Write to the school office about anything in this policy
            <template v-if="settings?.email || settings?.phone">
              :
              <span v-if="settings?.email">{{ settings.email }}</span>
              <span v-if="settings?.email && settings?.phone"> · </span>
              <span v-if="settings?.phone">{{ settings.phone }}</span>
            </template>
            <template v-else>
              through the <NuxtLink to="/contact" class="text-brand-primary underline">contact page</NuxtLink>
            </template>.
          </p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.privacy h2 {
  margin-bottom: 0.5rem;
  font-family: var(--font-display, inherit);
  font-size: 1.375rem;
  color: var(--color-brand-primary, inherit);
}
.privacy p + p,
.privacy ul + p {
  margin-top: 0.75rem;
}
.privacy ul {
  list-style: disc;
  padding-left: 1.25rem;
}
.privacy li + li {
  margin-top: 0.375rem;
}
</style>
