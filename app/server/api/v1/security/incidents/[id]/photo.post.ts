/** POST /api/v1/security/incidents/:id/photo (multipart) */
import { defineEventHandler, getRouterParam } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { readUpload } from '~/server/utils/multipart'
import { buildObjectKey, deleteObject, putObject } from '~/server/utils/storage'
import { setIncidentPhoto } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, [
    'security.incidents.report',
    'security.incidents.manage',
  ])
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.incidents.manage')
  const { file, meta } = await readUpload(event, 'security_photo')
  const objectKey = buildObjectKey(
    'security/incidents',
    [id],
    meta.fileName,
    crypto.randomUUID(),
  )
  await putObject(event, objectKey, await file.arrayBuffer(), meta.mimeType)
  try {
    return await setIncidentPhoto(id, objectKey, actor)
  } catch (e) {
    await deleteObject(event, objectKey)
    throw e
  }
})
