<script setup lang="ts">
import { parentsApi } from '~/services/parents'
import { formatApiError } from '~/utils/errors'
import type { ParentChildSummary } from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['students.view'] })

const children = ref<ParentChildSummary[]>([])
const loading = ref(true)
const error = ref<string | null>(null)

function fullName(child: ParentChildSummary): string {
  return [child.firstName, child.otherNames, child.lastName]
    .filter(Boolean)
    .join(' ')
}

function currentClass(child: ParentChildSummary): string {
  if (!child.currentClassName) return '—'
  return [child.currentClassName, child.currentSectionName]
    .filter(Boolean)
    .join(' · ')
}

async function loadChildren() {
  loading.value = true
  error.value = null
  try {
    const response = await parentsApi.listMyChildren()
    children.value = response.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(loadChildren)
</script>

<template>
  <div>
    <VcsPageHeader
      title="Children"
      description="View your linked children's profiles and published report cards."
    />

    <VcsLoadingState
      v-if="loading"
      variant="cards"
      :count="3"
      label="Loading linked children"
    />

    <VcsCard v-else-if="error">
      <div
        class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-danger"
        role="alert"
      >
        <p>{{ error }}</p>
        <VcsButton size="sm" variant="secondary" @click="loadChildren">
          Retry
        </VcsButton>
      </div>
    </VcsCard>

    <VcsCard v-else-if="children.length === 0" flush>
      <VcsEmptyState
        title="No children linked"
        description="No children are linked to your account yet. Please contact the school office for assistance."
      />
    </VcsCard>

    <ul v-else class="grid gap-4 md:grid-cols-2">
      <li v-for="child in children" :key="child.studentId">
        <VcsCard flush>
          <div class="p-6">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="text-h5 text-text-primary">{{ fullName(child) }}</h2>
                <p class="mt-1 text-body-sm text-text-secondary">
                  Admission no. {{ child.admissionNumber || '—' }}
                </p>
              </div>
              <VcsStatusBadge :status="child.status" />
            </div>

            <dl class="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <dt class="text-caption uppercase tracking-wide text-text-muted">
                  Relationship
                </dt>
                <dd class="mt-1 text-body-sm font-medium text-text-primary">
                  {{ child.relationship || '—' }}
                </dd>
              </div>
              <div>
                <dt class="text-caption uppercase tracking-wide text-text-muted">
                  Current class
                </dt>
                <dd class="mt-1 text-body-sm font-medium text-text-primary">
                  {{ currentClass(child) }}
                </dd>
              </div>
            </dl>

            <div
              class="mt-6 flex flex-wrap gap-2 border-t border-border-default pt-4"
            >
              <VcsButton
                size="sm"
                :to="`/portal/parent/children/${child.studentId}`"
              >
                View profile
              </VcsButton>
              <VcsButton
                size="sm"
                variant="secondary"
                :to="`/portal/parent/report-cards?studentId=${child.studentId}`"
              >
                Report cards
              </VcsButton>
            </div>
          </div>
        </VcsCard>
      </li>
    </ul>
  </div>
</template>
