import { describe, expect, it } from 'vitest'

import { assertSafeFilePath, buildFilePath, FileStorageError, validateFile } from '../src/index.js'
describe('files core', () => {
  it('builds safe scoped paths', () =>
    expect(
      buildFilePath({
        scope: 'company/1',
        entity: 'case',
        entityId: '42',
        filename: 'my report.pdf',
        version: 2,
      }),
    ).toBe('company%2F1/case/42/v2%2Fmy-report.pdf'))
  it('validates type, extension and size', () => {
    expect(
      validateFile(
        { name: 'x.pdf', type: 'application/pdf', size: 10 },
        { maxSize: 20, allowedTypes: ['application/pdf'], allowedExtensions: ['.pdf'] },
      ),
    ).toEqual({ valid: true })
    expect(
      validateFile(
        { name: 'x.exe', type: 'application/octet-stream', size: 30 },
        { maxSize: 20, allowedTypes: ['application/pdf'], allowedExtensions: ['.pdf'] },
      ).valid,
    ).toBe(false)
  })

  it('can require known size and reject empty or mismatched content', () => {
    expect(validateFile({ name: 'x.pdf' }, { requireSize: true })).toMatchObject({ valid: false })
    expect(
      validateFile({ name: 'x.pdf', body: new Uint8Array() }, { allowEmpty: false }),
    ).toMatchObject({ valid: false })
    expect(validateFile({ name: 'x.pdf', size: 3, body: new Uint8Array([1, 2]) })).toMatchObject({
      valid: false,
    })
  })

  it('returns stable issue codes and keeps human-readable errors', () => {
    const result = validateFile(
      { name: 'x.exe', type: 'application/zip', body: new Uint8Array([1, 2, 3]) },
      {
        maxSize: 2,
        allowedTypes: ['application/pdf'],
        allowedExtensions: ['.pdf'],
      },
    )

    expect(result).toMatchObject({
      valid: false,
      errors: [
        'File exceeds the maximum size of 2 bytes',
        'File type application/zip is not allowed',
        'File extension .exe is not allowed',
      ],
      issues: [
        { code: 'file_too_large', field: 'size', params: { actualSize: 3, maxSize: 2 } },
        { code: 'type_not_allowed', field: 'type' },
        { code: 'extension_not_allowed', field: 'name' },
      ],
    })
  })

  it('rejects traversal and malformed storage paths', () => {
    expect(() => assertSafeFilePath('folder/%2e%2e/private.txt')).toThrow(FileStorageError)
    expect(() => assertSafeFilePath('folder\\private.txt')).toThrow(FileStorageError)
    expect(() => assertSafeFilePath('folder%2F..%2Fprivate.txt')).toThrow(FileStorageError)
    expect(() => assertSafeFilePath('folder/%252e%252e/private.txt')).toThrow(FileStorageError)
    expect(() =>
      buildFilePath({ scope: 'company', entity: 'case', entityId: '..', filename: 'file.txt' }),
    ).toThrow(FileStorageError)
  })
})
