import type { FileObject } from '@doscientos/files-core'

export function stringMetadata(metadata: unknown): Record<string, string> | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined
  const entries = Object.entries(metadata).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  )
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function fileFromPath(path: string, bucket: string, metadata?: Record<string, string>): FileObject {
  const name = path.split('/').at(-1) ?? path
  return {
    path,
    name,
    contentType: metadata?.contentType ?? 'application/octet-stream',
    bucket,
    metadata,
  }
}
