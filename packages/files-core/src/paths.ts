export type FilePathInput = { scope: string; entity: string; entityId: string; filename: string; version?: number }
export function buildFilePath(input: FilePathInput): string {
  const filename = input.filename.trim().replace(/^\/+/, '').replaceAll(/[^a-zA-Z0-9._-]+/g, '-')
  const version = input.version ? 'v' + input.version + '/' : ''
  return [input.scope, input.entity, input.entityId, version + filename].map(encodeURIComponent).join('/')
}
