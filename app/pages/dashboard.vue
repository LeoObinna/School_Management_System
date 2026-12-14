<script setup lang="ts">
/**
 * Staff dashboard (Phase 19 migration). Presentation only: migrated to
 * the staff shell + VCS tokens + Vcs* components. All data loading,
 * permission gates and handlers are unchanged from the original.
 */
import { useAuthStore } from '~/stores/auth'
import { reportsApi } from '~/services/reports'
import { teachersApi } from '~/services/teachers'
import { studentsApi } from '~/services/students'
import { parentsApi } from '~/services/parents'
import { formatApiError } from '~/utils/errors'
import type {
  OverviewReport,
  ParentSelf,
  StudentSelf,
  TeacherSelf,
} from '~/shared/types'
import HealthStatus from '~/components/HealthStatus.vue'

definePageMeta({ layout: 'staff' })

const auth = useAuthStore()
const router = useRouter()

const overview = ref<OverviewReport | null>(null)
const overviewError = ref<string | null>(null)
const overviewLoading = ref(false)

const teacherSelf = ref<TeacherSelf | null>(null)
const studentSelf = ref<StudentSelf | null>(null)
const parentSelf = ref<ParentSelf | null>(null)

async function loadOverview() {
  if (!auth.can('reports.view')) return
  overviewLoading.value = true
  overviewError.value = null
  try {
    overview.value = await reportsApi.overview()
  } catch (e) {
    overviewError.value = formatApiError(e)
  } finally {
    overviewLoading.value = false
  }
}

/**
 * Best-effort fetch of the caller's teacher profile. The route 404s
 * when there is no linked teacher record (admins/students/parents),
 * which we treat as "no teacher widget" — not an error. Other errors
 * are silently dropped here so an unrelated network blip doesn't push
 * the admin dashboard offline.
 */
async function loadTeacherSelf() {
  if (!auth.can('dashboard.view')) return
  try {
    teacherSelf.value = await teachersApi.getMe()
  } catch {
    teacherSelf.value = null
  }
}

/**
 * Best-effort fetch of the caller's student profile. The route 404s
 * when there is no linked student record (admins/teachers/parents),
 * which we treat as "no student widget" — not an error. Mirrors the
 * teacher widget pattern so an unrelated network blip doesn't push
 * the admin dashboard offline.
 */
async function loadStudentSelf() {
  if (!auth.can('dashboard.view')) return
  try {
    studentSelf.value = await studentsApi.getMe()
  } catch {
    studentSelf.value = null
  }
}

/**
 * Best-effort fetch of the caller's parent profile. The route 404s
 * when there is no linked parent record (admins/teachers/students),
 * which we treat as "no parent widget" — not an error. Mirrors the
 * teacher/student widget pattern.
 */
async function loadParentSelf() {
  if (!auth.can('dashboard.view')) return
  try {
    parentSelf.value = await parentsApi.getMe()
  } catch {
    parentSelf.value = null
  }
}

async function onLogout() {
  await auth.logout()
  await router.replace('/auth/login')
}

onMounted(() => {
  void loadOverview()
  void loadTeacherSelf()
  void loadStudentSelf()
  void loadParentSelf()
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Dashboard"
      :description="`Welcome back, ${auth.user?.name ?? 'there'}.`"
    />

    <VcsCard :title="`Welcome, ${auth.user?.name ?? ''}`">
      <div class="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
        <div>
          <p class="text-text-muted">Roles</p>
          <p class="font-medium text-text-primary">
            {{ auth.roles.join(', ') || '—' }}
          </p>
        </div>
        <div>
          <p class="text-text-muted">Permissions</p>
          <p class="font-medium text-text-primary">
            {{ auth.permissions.length }} granted
          </p>
        </div>
        <div>
          <p class="text-text-muted">Example check</p>
          <p class="font-medium text-text-primary">
            students.view → {{ auth.can('students.view') ? 'yes' : 'no' }}
          </p>
        </div>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('dashboard.view') && teacherSelf"
      title="Your teaching dashboard"
    >
      <template #actions>
        <NuxtLink
          to="/teachers/me"
          class="text-sm text-brand-primary hover:underline"
        >
          View my dashboard →
        </NuxtLink>
      </template>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NuxtLink
          to="/my-classes"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            My classes
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ teacherSelf.classes.length }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/timetable"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            Today's periods
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ teacherSelf.todayTimetable.length }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/submissions/to-grade"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            Submissions to grade
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ teacherSelf.pendingSubmissionsCount }}
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('dashboard.view') && studentSelf"
      title="Your student dashboard"
    >
      <template #actions>
        <NuxtLink
          to="/students/me"
          class="text-sm text-brand-primary hover:underline"
        >
          View my dashboard →
        </NuxtLink>
      </template>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NuxtLink
          to="/timetable"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            Today's periods
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ studentSelf.todayTimetable.length }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/assignments"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            Pending assignments
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ studentSelf.pendingAssignments.length }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/my-results"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            My results
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ studentSelf.activeEnrollment ? studentSelf.activeEnrollment.className : '—' }}
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('dashboard.view') && parentSelf"
      title="Your parent dashboard"
    >
      <template #actions>
        <NuxtLink
          to="/parents/me"
          class="text-sm text-brand-primary hover:underline"
        >
          View my dashboard →
        </NuxtLink>
      </template>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NuxtLink
          to="/parents/me"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            My children
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ parentSelf.children.length }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/billing"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            Outstanding invoices
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ parentSelf.fees.outstandingInvoiceCount }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/my-results"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="text-xs uppercase tracking-wide text-text-muted">
            Children's results
          </p>
          <p class="mt-1 text-2xl font-semibold text-text-primary">
            {{ parentSelf.children.length }}
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard v-if="auth.can('reports.view')" title="School overview">
      <template #actions>
        <VcsButton variant="ghost" size="sm" @click="loadOverview">
          Refresh
        </VcsButton>
      </template>
      <div v-if="overviewLoading" class="text-sm text-text-muted">
        Loading…
      </div>
      <div
        v-else-if="overviewError"
        class="rounded-md bg-danger/10 p-3 text-sm text-danger"
      >
        {{ overviewError }}
      </div>
      <div v-else-if="overview" class="space-y-6">
        <div
          class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6"
        >
          <VcsStatCard
            label="Students"
            :value="overview.studentsTotal"
            :hint="`${overview.studentsActive} active · ${overview.studentsArchived} archived`"
          />
          <VcsStatCard label="Teachers" :value="overview.teachers" />
          <VcsStatCard label="Parents" :value="overview.parents" />
          <VcsStatCard label="Staff" :value="overview.staff" />
          <VcsStatCard
            label="Classes"
            :value="overview.classes"
            :hint="`${overview.sections} sections`"
          />
          <VcsStatCard label="Subjects" :value="overview.subjects" />
        </div>

        <div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div>
            <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
              Enrollments by status
            </p>
            <ul class="space-y-1 text-sm text-text-secondary">
              <li
                v-for="n in [
                  { k: 'active', v: overview.enrollmentsByStatus.active },
                  { k: 'completed', v: overview.enrollmentsByStatus.completed },
                  { k: 'promoted', v: overview.enrollmentsByStatus.promoted },
                  { k: 'repeated', v: overview.enrollmentsByStatus.repeated },
                  { k: 'withdrawn', v: overview.enrollmentsByStatus.withdrawn },
                ]"
                :key="n.k"
                class="flex justify-between"
              >
                <span class="capitalize">{{ n.k }}</span>
                <span class="font-medium text-text-primary">{{ n.v }}</span>
              </li>
            </ul>
          </div>
          <div>
            <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
              Announcements by status
            </p>
            <ul class="space-y-1 text-sm text-text-secondary">
              <li
                v-for="n in [
                  { k: 'draft', v: overview.announcementsByStatus.draft },
                  { k: 'scheduled', v: overview.announcementsByStatus.scheduled },
                  { k: 'published', v: overview.announcementsByStatus.published },
                  { k: 'archived', v: overview.announcementsByStatus.archived },
                ]"
                :key="n.k"
                class="flex justify-between"
              >
                <span class="capitalize">{{ n.k }}</span>
                <span class="font-medium text-text-primary">{{ n.v }}</span>
              </li>
            </ul>
          </div>
          <div>
            <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
              Events
            </p>
            <ul class="space-y-1 text-sm text-text-secondary">
              <li class="flex justify-between">
                <span>Upcoming</span>
                <span class="font-medium text-text-primary">{{
                  overview.eventsUpcoming
                }}</span>
              </li>
              <li class="flex justify-between">
                <span>Past</span>
                <span class="font-medium text-text-primary">{{
                  overview.eventsPast
                }}</span>
              </li>
            </ul>
            <NuxtLink
              to="/reports"
              class="mt-3 inline-block text-sm text-brand-primary hover:underline"
            >
              Full reports →
            </NuxtLink>
          </div>
        </div>
      </div>
    </VcsCard>

    <VcsCard
      v-if="
        auth.can('students.view') ||
        auth.can('parents.view') ||
        auth.can('teachers.view') ||
        auth.can('staff.view') ||
        auth.can('enrollments.create') ||
        auth.can('users.view') ||
        auth.can('roles.view')
      "
      title="People"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <NuxtLink
          v-if="auth.can('students.view')"
          to="/students"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Students</p>
          <p class="mt-1 text-sm text-text-secondary">Records, guardians and enrollment</p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('parents.view')"
          to="/parents"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Parents</p>
          <p class="mt-1 text-sm text-text-secondary">Guardian directory</p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('teachers.view')"
          to="/teachers"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Teachers</p>
          <p class="mt-1 text-sm text-text-secondary">Teaching staff</p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('staff.view')"
          to="/staff"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Staff</p>
          <p class="mt-1 text-sm text-text-secondary">Non-teaching staff</p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('enrollments.view') || auth.can('enrollments.create')"
          to="/enrollments"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Enrollments</p>
          <p class="mt-1 text-sm text-text-secondary">Student class placement</p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('users.view')"
          to="/users"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">User accounts</p>
          <p class="mt-1 text-sm text-text-secondary">
            Login accounts, roles and password reset
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('roles.view')"
          to="/roles"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Roles &amp; permissions</p>
          <p class="mt-1 text-sm text-text-secondary">
            View the 5 system roles and their permission grants
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="
        auth.can('academic_sessions.view') ||
        auth.can('classes.view') ||
        auth.can('subjects.view') ||
        auth.can('teacher_assignments.manage')
      "
      title="Academics"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NuxtLink
          v-if="auth.can('academic_sessions.view')"
          to="/academics/sessions"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Sessions &amp; terms</p>
          <p class="mt-1 text-sm text-text-secondary">
            Academic calendar and current term
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('classes.view')"
          to="/academics/classes"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Classes &amp; sections</p>
          <p class="mt-1 text-sm text-text-secondary">
            Class structure, sections and offered subjects
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('subjects.view')"
          to="/academics/subjects"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Subjects</p>
          <p class="mt-1 text-sm text-text-secondary">
            School subject catalogue
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('teacher_assignments.manage')"
          to="/academics/assignments"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Teacher assignments</p>
          <p class="mt-1 text-sm text-text-secondary">
            Teacher subjects and class allocations
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('timetable.view') || auth.can('attendance.view')"
      title="Schedule"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NuxtLink
          v-if="auth.can('timetable.view')"
          to="/timetable"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Timetable</p>
          <p class="mt-1 text-sm text-text-secondary">
            Weekly lessons, rooms and conflict checks
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('attendance.view')"
          to="/attendance"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Attendance</p>
          <p class="mt-1 text-sm text-text-secondary">
            Daily registers, approval and reports
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('assignments.view') || auth.can('resources.view')"
      title="Teaching"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NuxtLink
          v-if="auth.can('assignments.view')"
          to="/assignments"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Assignments</p>
          <p class="mt-1 text-sm text-text-secondary">
            Set work, submit, grade and track feedback
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('resources.view')"
          to="/resources"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Resources</p>
          <p class="mt-1 text-sm text-text-secondary">
            Shared documents and learning materials
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('documents.view')"
          to="/documents"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Documents</p>
          <p class="mt-1 text-sm text-text-secondary">
            School policies, letters, certificates and staff files
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('fees.view') || auth.can('invoices.view')"
      title="Finance"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NuxtLink
          v-if="auth.can('fees.view')"
          to="/finance/fees"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Fees</p>
          <p class="mt-1 text-sm text-text-secondary">
            Fee structures and fee items per session and class
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('invoices.view')"
          to="/finance/invoices"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Invoices &amp; payments</p>
          <p class="mt-1 text-sm text-text-secondary">
            Issue invoices, verify payments and refunds
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('invoices.view')"
          to="/billing"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">My billing</p>
          <p class="mt-1 text-sm text-text-secondary">
            Student and parent view of invoices and receipts
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard v-if="auth.can('admissions.view')" title="Admissions">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NuxtLink
          to="/manage/admissions"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Applications</p>
          <p class="mt-1 text-sm text-text-secondary">
            Intake, documents, assessments, decisions and enrollment
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('announcements.view') || auth.can('notifications.view') || auth.can('messages.view') || auth.can('contact_messages.view')"
      title="Communication"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink
          v-if="auth.can('announcements.view')"
          to="/manage/announcements"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Announcements</p>
          <p class="mt-1 text-sm text-text-secondary">
            Draft, publish and archive school-wide notices
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('notifications.view')"
          to="/notifications"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Notifications</p>
          <p class="mt-1 text-sm text-text-secondary">
            View and manage your personal notifications
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('messages.view')"
          to="/messages"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Messages</p>
          <p class="mt-1 text-sm text-text-secondary">
            Internal messaging between staff and users
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('contact_messages.view')"
          to="/manage/contact-messages"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Contact inbox</p>
          <p class="mt-1 text-sm text-text-secondary">
            Messages from the public website contact form
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('events.view') || auth.can('gallery.view')"
      title="Events &amp; gallery"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NuxtLink
          v-if="auth.can('events.view')"
          to="/manage/events"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Events</p>
          <p class="mt-1 text-sm text-text-secondary">
            School events with audience targeting
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('gallery.view')"
          to="/manage/gallery"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Gallery</p>
          <p class="mt-1 text-sm text-text-secondary">
            Photo albums with R2-backed images
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard v-if="auth.can('reports.view')" title="Reports">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NuxtLink
          to="/reports"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Operational reports</p>
          <p class="mt-1 text-sm text-text-secondary">
            Overview counts, attendance and enrollment reports, CSV exports
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard
      v-if="auth.can('imports.manage') || auth.can('backup.manage')"
      title="Data operations"
    >
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NuxtLink
          v-if="auth.can('imports.manage')"
          to="/manage/imports"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Staged import</p>
          <p class="mt-1 text-sm text-text-secondary">
            Validate a CSV, review every row, then commit or roll back
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="auth.can('backup.manage')"
          to="/manage/backups"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Backups</p>
          <p class="mt-1 text-sm text-text-secondary">
            Encrypted snapshots and the restore drill evidence
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard v-if="auth.can('inventory.view')" title="Inventory">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NuxtLink
          to="/inventory"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Stock ledger</p>
          <p class="mt-1 text-sm text-text-secondary">
            Books and equipment catalog with quantities and condition
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard v-if="auth.can('audit_logs.view')" title="Audit logs">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <NuxtLink
          to="/audit-logs"
          class="block rounded-lg border border-border-default bg-surface p-4 transition-colors hover:border-brand-primary hover:bg-surface-subtle"
        >
          <p class="font-medium text-text-primary">Audit log viewer</p>
          <p class="mt-1 text-sm text-text-secondary">
            Security and sensitive-operation events with CSV export
          </p>
        </NuxtLink>
      </div>
    </VcsCard>

    <VcsCard title="System Health">
      <HealthStatus />
    </VcsCard>
  </div>
</template>
