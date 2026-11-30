import type { FileSource } from './types.js'

export type FileValidationOptions = {
  maxSize?: number
  allowedTypes?: readonly string[]
  allowedExtensions?: readonly string[]
  /** Reject missing/unknown sizes. Recommended for server-side uploads. */
  requireSize?: boolean
  /** Reject missing MIME types when a type allowlist is configured. */
  requireType?: boolean
  /** Defaults to true for backwards compatibility. */
  allowEmpty?: boolean
}

export type FileValidationIssueCode =
  | 'size_required'
  | 'size_invalid'
  | 'file_empty'
  | 'file_too_large'
  | 'type_required'
  | 'type_not_allowed'
  | 'extension_not_allowed'
  | 'size_mismatch'

export type FileValidationIssue = {
  code: FileValidationIssueCode
  field: 'size' | 'type' | 'name' | 'body'
  message: string
  params?: Readonly<Record<string, string | number>>
}

export type FileValidationResult =
  | { valid: true }
  | { valid: false; errors: readonly string[]; issues: readonly FileValidationIssue[] }

function sourceSize(source: FileSource): number | undefined {
  if (source instanceof Blob) return source.size
  if (source instanceof ArrayBuffer) return source.byteLength
  if (source instanceof Uint8Array) return source.byteLength
  return undefined
}
export function validateFile(
  file: { name?: string; type?: string; size?: number; body?: FileSource },
  options: FileValidationOptions = {},
): FileValidationResult {
  const issues: FileValidationIssue[] = []
  const addIssue = (
    code: FileValidationIssueCode,
    field: FileValidationIssue['field'],
    message: string,
    params?: FileValidationIssue['params'],
  ) => issues.push({ code, field, message, ...(params ? { params } : {}) })
  const actualSize = file.body !== undefined ? sourceSize(file.body) : undefined
  const size = actualSize ?? file.size
  if (options.requireSize && size === undefined) {
    addIssue('size_required', 'size', 'File size is required')
  }
  if (size !== undefined && (!Number.isFinite(size) || size < 0)) {
    addIssue('size_invalid', 'size', 'File size is invalid')
  }
  if (options.allowEmpty === false && size === 0) {
    addIssue('file_empty', 'body', 'File must not be empty')
  }
  if (options.maxSize !== undefined && size !== undefined && size > options.maxSize) {
    addIssue(
      'file_too_large',
      'size',
      'File exceeds the maximum size of ' + options.maxSize + ' bytes',
      {
        actualSize: size,
        maxSize: options.maxSize,
      },
    )
  }
  if (options.allowedTypes?.length) {
    const type = file.type?.trim().toLowerCase()
    if (!type && options.requireType) addIssue('type_required', 'type', 'File type is required')
    else if (
      type &&
      !options.allowedTypes.some((allowed) => allowed.trim().toLowerCase() === type)
    ) {
      addIssue('type_not_allowed', 'type', 'File type ' + file.type + ' is not allowed', {
        actualType: file.type ?? '',
      })
    }
  }
  if (options.allowedExtensions?.length && file.name) {
    const extension = file.name.includes('.')
      ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      : ''
    if (!options.allowedExtensions.map((item) => item.toLowerCase()).includes(extension)) {
      addIssue(
        'extension_not_allowed',
        'name',
        'File extension ' + (extension || '(none)') + ' is not allowed',
        { actualExtension: extension || '(none)' },
      )
    }
  }
  if (file.size !== undefined && actualSize !== undefined && file.size !== actualSize) {
    addIssue('size_mismatch', 'size', 'Declared file size does not match its content', {
      declaredSize: file.size,
      actualSize,
    })
  }
  return issues.length
    ? { valid: false, errors: issues.map((issue) => issue.message), issues }
    : { valid: true }
}
