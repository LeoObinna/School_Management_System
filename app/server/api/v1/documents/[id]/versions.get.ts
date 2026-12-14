/** GET /api/v1/documents/:id/versions — immutable version history. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import {
  getDocumentForActor,
  listDocumentVersions,
} from '~/server/services/documents'
import { canDownloadDocumentCategory } from '~/shared/utils/document-security-policy'
import { smsForbidden } from '~/server/utils/http-errors'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const actor = await resolveActorProfile(event, 'documents.manage')
  const access = await getDocumentForActor(id, actor)
  if (!canDownloadDocumentCategory(access.document.category, auth.roles)) {
    throw smsForbidden('Your role cannot access documents in this category.')
  }
  return { data: await listDocumentVersions(id, actor) }
})
