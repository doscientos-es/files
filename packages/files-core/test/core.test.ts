import { describe, expect, it } from 'vitest'
import { buildFilePath, validateFile } from '../src/index.js'
describe('files core', () => {
  it('builds safe scoped paths', () => expect(buildFilePath({ scope: 'company/1', entity: 'case', entityId: '42', filename: 'my report.pdf', version: 2 })).toBe('company%2F1/case/42/v2%2Fmy-report.pdf'))
  it('validates type, extension and size', () => {
    expect(validateFile({ name: 'x.pdf', type: 'application/pdf', size: 10 }, { maxSize: 20, allowedTypes: ['application/pdf'], allowedExtensions: ['.pdf'] })).toEqual({ valid: true })
    expect(validateFile({ name: 'x.exe', type: 'application/octet-stream', size: 30 }, { maxSize: 20, allowedTypes: ['application/pdf'], allowedExtensions: ['.pdf'] }).valid).toBe(false)
  })
})
