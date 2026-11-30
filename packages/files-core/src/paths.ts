import { FileStorageError } from './errors.js'

export type FilePathInput = {
  scope: string
  entity: string
  entityId: string
  filename: string
  version?: number
}

export function assertSafeFilePath(path: string): void {
  const invalid = () =>
    new FileStorageError('invalid_path', 'validate_path', 'File path is invalid.')
  if (
    !path ||
    path.trim() !== path ||
    path.startsWith('/') ||
    path.endsWith('/') ||
    /[\\\u0000-\u001f\u007f]/.test(path)
  ) {
    throw invalid()
  }

  const segments = path.split('/')
  if (segments.some((segment) => !segment)) throw invalid()
  for (const segment of segments) {
    let decoded: string
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      throw invalid()
    }
    for (let depth = 0; depth < 4; depth++) {
      if (/[\\\u0000-\u001f\u007f]/.test(decoded)) throw invalid()
      if (decoded.split('/').some((part) => part === '.' || part === '..')) throw invalid()
      if (!/%[a-f0-9]{2}/i.test(decoded)) break
      try {
        decoded = decodeURIComponent(decoded)
      } catch {
        throw invalid()
      }
    }
  }
}

export function buildFilePath(input: FilePathInput): string {
  const components = [input.scope, input.entity, input.entityId]
  if (
    components.some(
      (part) => !part.trim() || part === '.' || part === '..' || /[\u0000-\u001f\u007f]/.test(part),
    )
  ) {
    throw new FileStorageError('invalid_path', 'build_path', 'File path components are invalid.')
  }
  if (input.version !== undefined && (!Number.isSafeInteger(input.version) || input.version < 1)) {
    throw new FileStorageError(
      'invalid_path',
      'build_path',
      'File version must be a positive integer.',
    )
  }

  const filename = input.filename
    .trim()
    .replace(/^\/+/, '')
    .replaceAll(/[^a-zA-Z0-9._-]+/g, '-')
  if (!filename || filename === '.' || filename === '..') {
    throw new FileStorageError('invalid_path', 'build_path', 'File name is invalid.')
  }

  const lastSegment = input.version === undefined ? filename : 'v' + input.version + '/' + filename
  const segments = [...components, lastSegment]
  const path = segments.map(encodeURIComponent).join('/')
  assertSafeFilePath(path)
  return path
}
