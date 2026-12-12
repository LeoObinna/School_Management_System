<script setup lang="ts">
import type { StudentProfileDetail } from '~/shared/types'

const props = defineProps<{
  profile: StudentProfileDetail
}>()

/** Active enrollment drives the current class shown in the summary. */
const currentEnrollment = computed(
  () =>
    props.profile.enrollments.find(
      (enrollment) => enrollment.status === 'active',
    ) ?? null,
)

const currentClassName = computed(() => {
  const enrollment = currentEnrollment.value
  if (!enrollment) return '—'
  return (
    [enrollment.className, enrollment.sectionName]
      .filter((part) => part?.trim())
      .join(' · ') || '—'
  )
})

const dateFormatter = new Intl.DateTimeFormat('en-NG', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

function display(value: string | null | undefined): string {
  return value?.trim() || '—'
}

function fullName(person: {
  firstName: string
  lastName: string
  otherNames: string | null
}): string {
  return (
    [person.firstName, person.otherNames, person.lastName]
      .filter((part) => part?.trim())
      .join(' ') || '—'
  )
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T00:00:00.000Z`
    : value
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date)
}
</script>

<template>
  <div class="space-y-6">
    <VcsCard title="Personal & contact details">
      <dl class="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">
            Admission number
          </dt>
          <dd class="mt-1 break-words text-body-sm font-medium text-text-primary">
            {{ display(profile.student.admissionNumber) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">
            Full name
          </dt>
          <dd class="mt-1 break-words text-body-sm font-medium text-text-primary">
            {{ fullName(profile.student) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Status</dt>
          <dd class="mt-1">
            <VcsStatusBadge :status="profile.student.status" />
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">
            Current class
          </dt>
          <dd class="mt-1 break-words text-body-sm font-medium text-text-primary">
            {{ currentClassName }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Gender</dt>
          <dd class="mt-1 text-body-sm font-medium capitalize text-text-primary">
            {{ display(profile.student.gender) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">
            Date of birth
          </dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ formatDate(profile.student.dateOfBirth) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">
            Blood group
          </dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ display(profile.student.bloodGroup) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">
            Nationality
          </dt>
          <dd class="mt-1 break-words text-body-sm font-medium text-text-primary">
            {{ display(profile.student.nationality) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Religion</dt>
          <dd class="mt-1 break-words text-body-sm font-medium text-text-primary">
            {{ display(profile.student.religion) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">
            Enrolled date
          </dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ formatDate(profile.student.enrolledAt) }}
          </dd>
        </div>
        <div class="sm:col-span-2 lg:col-span-3">
          <dt class="text-caption uppercase tracking-wide text-text-muted">Address</dt>
          <dd
            class="mt-1 whitespace-pre-line break-words text-body-sm font-medium text-text-primary"
          >
            {{ display(profile.student.address) }}
          </dd>
        </div>
      </dl>
    </VcsCard>

    <VcsCard :title="`Guardians (${profile.guardians.length})`" flush>
      <VcsEmptyState
        v-if="profile.guardians.length === 0"
        title="No guardians linked"
        description="Guardian contact information will appear here once it has been linked to this student."
      />
      <ul v-else class="divide-y divide-border-default">
        <li
          v-for="guardian in profile.guardians"
          :key="guardian.parentId"
          class="px-6 py-5"
        >
          <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <h3 class="break-words text-body font-semibold text-text-primary">
              {{ fullName(guardian.parent) }}
            </h3>
            <div class="flex flex-wrap gap-2" aria-label="Guardian relationship">
              <VcsBadge pill>{{ display(guardian.relationship) }}</VcsBadge>
              <VcsBadge v-if="guardian.isPrimary" tone="info" pill>Primary</VcsBadge>
              <VcsBadge v-if="guardian.isEmergencyContact" tone="warning" pill>
                Emergency
              </VcsBadge>
            </div>
          </div>
          <dl class="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">Email</dt>
              <dd class="mt-1 break-words text-body-sm text-text-secondary">
                {{ display(guardian.parent.email) }}
              </dd>
            </div>
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">Phone</dt>
              <dd class="mt-1 break-words text-body-sm text-text-secondary">
                {{ display(guardian.parent.phone) }}
              </dd>
            </div>
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">
                Occupation
              </dt>
              <dd class="mt-1 break-words text-body-sm text-text-secondary">
                {{ display(guardian.parent.occupation) }}
              </dd>
            </div>
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">Address</dt>
              <dd
                class="mt-1 whitespace-pre-line break-words text-body-sm text-text-secondary"
              >
                {{ display(guardian.parent.address) }}
              </dd>
            </div>
          </dl>
        </li>
      </ul>
    </VcsCard>

    <VcsCard :title="`Enrollment history (${profile.enrollments.length})`" flush>
      <VcsEmptyState
        v-if="profile.enrollments.length === 0"
        title="No enrollment history"
        description="No enrollment records are available for this student."
      />
      <ol v-else class="divide-y divide-border-default">
        <li
          v-for="enrollment in profile.enrollments"
          :key="enrollment.id"
          class="px-6 py-5"
        >
          <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p class="text-caption uppercase tracking-wide text-text-muted">
                Session / term
              </p>
              <h3 class="mt-1 break-words text-body font-semibold text-text-primary">
                {{ display(enrollment.sessionName) }} ·
                {{ display(enrollment.termName) }}
              </h3>
            </div>
            <VcsStatusBadge :status="enrollment.status" />
          </div>
          <dl class="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">Class</dt>
              <dd class="mt-1 break-words text-body-sm text-text-secondary">
                {{ display(enrollment.className) }}
              </dd>
            </div>
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">Section</dt>
              <dd class="mt-1 break-words text-body-sm text-text-secondary">
                {{ display(enrollment.sectionName) }}
              </dd>
            </div>
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">
                Roll number
              </dt>
              <dd class="mt-1 break-words text-body-sm text-text-secondary">
                {{ display(enrollment.rollNumber) }}
              </dd>
            </div>
            <div>
              <dt class="text-caption uppercase tracking-wide text-text-muted">
                Enrollment date
              </dt>
              <dd class="mt-1 text-body-sm text-text-secondary">
                {{ formatDate(enrollment.enrollmentDate) }}
              </dd>
            </div>
            <div class="sm:col-span-2 lg:col-span-4">
              <dt class="text-caption uppercase tracking-wide text-text-muted">Notes</dt>
              <dd
                class="mt-1 whitespace-pre-line break-words text-body-sm text-text-secondary"
              >
                {{ display(enrollment.notes) }}
              </dd>
            </div>
          </dl>
        </li>
      </ol>
    </VcsCard>
  </div>
</template>
