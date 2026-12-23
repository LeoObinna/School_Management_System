<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { galleryApi } from '~/services/events'
import { formatApiError } from '~/utils/errors'
import type {
  GalleryAlbumDetail,
  GalleryAlbumListItem,
  GalleryImage,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['gallery.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('gallery.manage'))

const R2_NOTICE =
  'Image upload/download requires `npm run cf:dev` or a deployed environment'

// ---------------------------------------------------------------------------
// Album list + pagination
// ---------------------------------------------------------------------------

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(R2_NOTICE)
const albums = ref<GalleryAlbumListItem[]>([])

const page = ref(1)
const perPage = 12
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

async function loadAlbums() {
  loading.value = true
  loadError.value = null
  try {
    const result = await galleryApi.listAlbums({
      page: page.value,
      perPage,
    })
    albums.value = result.data
    total.value = result.meta.total
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void loadAlbums()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('en-NG') : '—'
}

// Per-image thumbnail failure domain: a missing/failed thumbnail falls
// back to the original object URL for that image only (never resets the
// whole grid). Image ids are UUIDs, so stale entries are harmless, but
// the map is reset whenever a different album is opened.
const failedThumbs = ref<Record<string, true>>({})

function tileSrc(albumId: string, image: GalleryImage): string {
  return failedThumbs.value[image.id]
    ? galleryApi.imageUrl(albumId, image.id)
    : galleryApi.thumbnailUrl(albumId, image.id)
}

function onThumbError(image: GalleryImage): void {
  if (!failedThumbs.value[image.id]) {
    failedThumbs.value = {
      ...failedThumbs.value,
      [image.id]: true,
    }
  }
}

function fmtBytes(value: number | null): string {
  if (!value) return ''
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

// ---------------------------------------------------------------------------
// Album create / edit modal
// ---------------------------------------------------------------------------

const albumModalOpen = ref(false)
const editingAlbumId = ref<string | null>(null)
const albumSaving = ref(false)
const albumError = ref<string | null>(null)
const albumForm = reactive({
  title: '',
  description: '',
  eventId: '',
  isPublished: false,
})

function resetAlbumForm() {
  Object.assign(albumForm, {
    title: '',
    description: '',
    eventId: '',
    isPublished: false,
  })
}

function openCreateAlbum() {
  editingAlbumId.value = null
  resetAlbumForm()
  albumError.value = null
  albumModalOpen.value = true
}

function openEditAlbum(album: GalleryAlbumListItem) {
  editingAlbumId.value = album.id
  Object.assign(albumForm, {
    title: album.title,
    description: album.description ?? '',
    eventId: album.eventId ?? '',
    isPublished: album.isPublished,
  })
  albumError.value = null
  albumModalOpen.value = true
}

async function submitAlbumForm() {
  albumSaving.value = true
  albumError.value = null
  const body = {
    title: albumForm.title.trim(),
    description: albumForm.description.trim() || null,
    eventId: albumForm.eventId.trim() || null,
    isPublished: albumForm.isPublished,
  }
  try {
    if (editingAlbumId.value) {
      await galleryApi.updateAlbum(editingAlbumId.value, body)
    } else {
      await galleryApi.createAlbum(body)
    }
    albumModalOpen.value = false
    await loadAlbums()
  } catch (e) {
    albumError.value = formatApiError(e)
  } finally {
    albumSaving.value = false
  }
}

async function deleteAlbum(album: GalleryAlbumListItem) {
  if (!window.confirm(`Delete album "${album.title}" and all its images?`)) {
    return
  }
  try {
    await galleryApi.deleteAlbum(album.id)
    await loadAlbums()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// ---------------------------------------------------------------------------
// Album detail modal
// ---------------------------------------------------------------------------

const detailOpen = ref(false)
const detailLoading = ref(false)
const selected = ref<GalleryAlbumDetail | null>(null)

async function openDetail(album: GalleryAlbumListItem) {
  detailOpen.value = true
  detailLoading.value = true
  selected.value = null
  failedThumbs.value = {}
  try {
    selected.value = await galleryApi.getAlbum(album.id)
  } catch (e) {
    loadError.value = formatApiError(e)
    detailOpen.value = false
  } finally {
    detailLoading.value = false
  }
}

function refreshDetail(detail: GalleryAlbumDetail) {
  selected.value = detail
}

// ---------------------------------------------------------------------------
// Image upload / delete
// ---------------------------------------------------------------------------

const uploadFile = ref<File | null>(null)
const uploadCaption = ref('')
const uploadDuration = ref<string>('')
const uploading = ref(false)
const uploadError = ref<string | null>(null)

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  uploadFile.value = input.files?.[0] ?? null
}

async function submitUpload() {
  if (!selected.value) return
  if (!uploadFile.value) {
    uploadError.value = 'Choose a file to upload.'
    return
  }
  uploading.value = true
  uploadError.value = null
  const file = uploadFile.value
  const form = new FormData()
  form.append('file', file)
  form.append('caption', uploadCaption.value.trim())
  if (uploadDuration.value.trim()) {
    form.append('durationSeconds', uploadDuration.value.trim())
  }
  try {
    refreshDetail(await galleryApi.uploadImage(selected.value.id, form))
    uploadFile.value = null
    uploadCaption.value = ''
    uploadDuration.value = ''
    await loadAlbums()
  } catch (e) {
    uploadError.value = formatApiError(e)
  } finally {
    uploading.value = false
  }
}

async function deleteImage(image: GalleryImage) {
  if (!selected.value) return
  if (!window.confirm(`Delete image "${image.fileName}"?`)) return
  try {
    refreshDetail(
      await galleryApi.deleteImage(selected.value.id, image.id),
    )
    await loadAlbums()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Gallery"
      description="Photo albums and images from school events."
    >
      <template v-if="canManage" #actions>
        <VcsButton @click="openCreateAlbum">New album</VcsButton>
      </template>
    </VcsPageHeader>

    <p
      v-if="notice"
      class="rounded-md bg-warning/10 p-3 text-body-sm text-warning"
      @click="notice = null"
    >
      {{ notice }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="cards" :count="3" label="Loading albums" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="albums.length === 0" flush>
      <VcsEmptyState title="No albums found." />
    </VcsCard>

    <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <VcsCard v-for="album in albums" :key="album.id">
        <button
          class="text-left text-body font-semibold text-text-primary hover:underline"
          @click="openDetail(album)"
        >
          {{ album.title }}
        </button>
        <p v-if="album.description" class="mt-1 text-body-sm text-text-secondary">
          {{ album.description }}
        </p>
        <dl class="mt-3 space-y-1 text-caption text-text-muted">
          <div>
            {{ album.imageCount }} photo(s)
            <span v-if="album.videoCount"> · {{ album.videoCount }} video(s)</span>
          </div>
          <div v-if="album.eventName">Event: {{ album.eventName }}</div>
        </dl>
        <div v-if="canManage" class="mt-4 flex gap-3 text-caption">
          <button class="text-text-secondary hover:underline" @click="openEditAlbum(album)">
            Edit
          </button>
          <button class="text-danger hover:underline" @click="deleteAlbum(album)">
            Delete
          </button>
        </div>
      </VcsCard>
    </div>

    <div
      v-if="total > 0"
      class="flex items-center justify-between text-body-sm text-text-secondary"
    >
      <span>{{ total }} album(s) · page {{ page }} of {{ lastPage }}</span>
      <div class="flex gap-2">
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page <= 1"
          @click="page--; void loadAlbums()"
        >
          Previous
        </VcsButton>
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page >= lastPage"
          @click="page++; void loadAlbums()"
        >
          Next
        </VcsButton>
      </div>
    </div>

    <!-- Album create / edit -->
    <VcsModal
      :open="albumModalOpen"
      :title="editingAlbumId ? 'Edit album' : 'New album'"
      size="md"
      @close="albumModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitAlbumForm">
        <p v-if="albumError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ albumError }}
        </p>
        <VcsInput
          v-model="albumForm.title"
          label="Title"
          required
          :maxlength="255"
        />
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Description</span>
          <textarea
            v-model="albumForm.description"
            rows="3"
            maxlength="5000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
        <VcsInput
          v-model="albumForm.eventId"
          label="Event ID (optional)"
          :maxlength="36"
          placeholder="UUID of a school event"
        />
        <label class="flex items-center gap-2 text-body-sm text-text-primary">
          <input
            v-model="albumForm.isPublished"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Published
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton variant="secondary" @click="albumModalOpen = false">
            Cancel
          </VcsButton>
          <VcsButton type="submit" :disabled="albumSaving">
            {{ albumSaving ? 'Saving…' : 'Save album' }}
          </VcsButton>
        </div>
      </form>
    </VcsModal>

    <!-- Album detail -->
    <VcsModal
      :open="detailOpen"
      :title="selected ? selected.title : 'Album'"
      size="lg"
      @close="detailOpen = false"
    >
      <div v-if="detailLoading" class="text-body-sm text-text-muted">Loading…</div>
      <div v-else-if="selected" class="space-y-6">
        <div class="flex flex-wrap items-center gap-3 text-body-sm text-text-secondary">
          <span>{{ selected.images.length }} image(s)</span>
          <span v-if="selected.eventName"> · {{ selected.eventName }}</span>
        </div>

        <div v-if="selected.images.length" class="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div
            v-for="image in selected.images"
            :key="image.id"
            class="overflow-hidden rounded-md border border-border-default bg-surface-subtle"
          >
            <video
              v-if="image.mediaType === 'video'"
              :src="galleryApi.imageUrl(selected.id, image.id)"
              :poster="image.thumbObjectKey ? tileSrc(selected.id, image) : undefined"
              controls
              playsinline
              preload="metadata"
              class="h-32 w-full bg-black object-cover"
            />
            <img
              v-else
              :src="tileSrc(selected.id, image)"
              :alt="image.caption || image.fileName"
              loading="lazy"
              decoding="async"
              width="480"
              class="h-32 w-full object-cover"
              @error="onThumbError(image)"
            >
            <div class="p-2 text-caption">
              <p class="truncate font-medium text-text-primary">{{ image.fileName }}</p>
              <p v-if="image.caption" class="text-text-secondary">{{ image.caption }}</p>
              <p v-if="image.sizeBytes" class="text-text-muted">
                {{ fmtBytes(image.sizeBytes) }} · {{ fmtDate(image.createdAt) }}
              </p>
              <div class="mt-2 flex gap-3">
                <a
                  :href="galleryApi.imageUrl(selected.id, image.id)"
                  target="_blank"
                  class="font-medium text-brand-primary hover:underline"
                >
                  Download
                </a>
                <button
                  v-if="canManage"
                  class="text-danger hover:underline"
                  @click="deleteImage(image)"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
        <p v-else class="text-body-sm text-text-muted">No images in this album yet.</p>

        <div v-if="canManage" class="border-t border-border-default pt-4">
          <h3 class="mb-2 text-caption font-semibold uppercase tracking-wide text-text-muted">
            Upload photo or video
          </h3>
          <div class="flex flex-wrap items-end gap-3">
            <input
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime"
              class="text-body-sm text-text-secondary"
              @change="onFileChange"
            >
            <VcsInput
              v-model="uploadCaption"
              label="Caption"
              :maxlength="500"
              class="w-full sm:w-56"
            />
            <VcsInput
              v-model="uploadDuration"
              label="Video length (s, optional)"
              type="number"
              min="0"
              class="w-full sm:w-40"
            />
            <VcsButton :disabled="uploading" @click="submitUpload">
              {{ uploading ? 'Uploading…' : 'Upload' }}
            </VcsButton>
            <p v-if="uploadError" class="w-full text-body-sm text-danger">
              {{ uploadError }}
            </p>
          </div>
        </div>
      </div>
    </VcsModal>
  </div>
</template>
