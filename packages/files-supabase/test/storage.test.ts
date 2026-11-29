import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import { createSupabaseFileStorage } from '../src'

function fixture() {
  const bucket = {
    upload: vi.fn(),
    createSignedUrl: vi.fn(),
    download: vi.fn(),
    remove: vi.fn(),
    list: vi.fn(),
    getPublicUrl: vi.fn(),
  }
  const from = vi.fn(() => bucket)
  const client = { storage: { from } } as unknown as SupabaseClient
  return { bucket, from, storage: createSupabaseFileStorage(client, { bucket: 'tenant-fixture', defaultSignedUrlExpiry: 45 }) }
}

describe('Supabase Storage adapter', () => {
  it('uses the supplied client and bucket and does not overwrite uploads by default', async () => {
    const { bucket, from, storage } = fixture()
    bucket.upload.mockResolvedValue({ data: { path: 'a/first.pdf' }, error: null })
    const body = new Uint8Array([1, 2])
    const result = await storage.upload({ path: 'a/first.pdf', body, contentType: 'application/pdf' })
    expect(from).toHaveBeenCalledWith('tenant-fixture')
    expect(bucket.upload).toHaveBeenCalledWith('a/first.pdf', body, expect.objectContaining({ upsert: false, contentType: 'application/pdf' }))
    expect(result).toMatchObject({ path: 'a/first.pdf', file: { name: 'first.pdf', bucket: 'tenant-fixture', contentType: 'application/pdf' } })
  })

  it('uses signed URLs for private reads/previews with explicit purpose and short expiry', async () => {
    const { bucket, storage } = fixture()
    bucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://signed.example.test/object' }, error: null })
    await expect(storage.getDownloadUrl('a/report.pdf', { download: 'document.pdf' })).resolves.toMatchObject({ url: 'https://signed.example.test/object', expiresAt: expect.any(Date) })
    expect(bucket.createSignedUrl).toHaveBeenNthCalledWith(1, 'a/report.pdf', 45, { download: 'document.pdf' })
    await storage.getPreviewUrl('a/photo.png', { width: 240, resize: 'contain' })
    expect(bucket.createSignedUrl).toHaveBeenNthCalledWith(2, 'a/photo.png', 45, expect.objectContaining({ transform: expect.objectContaining({ width: 240, resize: 'contain' }) }))
    expect(bucket.getPublicUrl).not.toHaveBeenCalled()
  })

  it('returns partial success when individual downloads fail', async () => {
    const { bucket, storage } = fixture()
    const forbidden = new Error('not authorized')
    bucket.download.mockResolvedValueOnce({ data: new Blob(['ok'], { type: 'text/plain' }), error: null })
    bucket.download.mockResolvedValueOnce({ data: null, error: forbidden })
    await expect(storage.downloadMany(['a/okay.txt', 'a/inaccessible.txt'])).resolves.toMatchObject({
      succeeded: [{ name: 'okay.txt', contentType: 'text/plain' }],
      failed: [{ input: 'a/inaccessible.txt', error: forbidden }],
    })
  })

  it('normalizes nullable provider metadata to the neutral file contract', async () => {
    const { bucket, storage } = fixture()
    bucket.list.mockResolvedValue({
      data: [
        { name: 'one.pdf', metadata: { mimetype: 'application/pdf', size: 12, publicLabel: 'Report' } },
        { name: 'other.pdf', metadata: null },
      ],
      error: null,
    })
    await expect(storage.list({ prefix: 'folder' })).resolves.toMatchObject([
      { path: 'folder/one.pdf', size: 12, contentType: 'application/pdf', metadata: { mimetype: 'application/pdf', publicLabel: 'Report' } },
      { path: 'folder/other.pdf', contentType: 'application/octet-stream', metadata: undefined },
    ])
    const [first] = await storage.list({ prefix: 'folder' })
    expect(first?.metadata).not.toHaveProperty('size')
  })

  it('does not report successful deletes when the storage API declines the whole list', async () => {
    const { bucket, storage } = fixture()
    const denied = new Error('not authorized')
    bucket.remove.mockResolvedValue({ data: null, error: denied })
    await expect(storage.removeMany(['a/one', { path: 'a/two' }])).resolves.toEqual({
      succeeded: [], failed: [{ input: 'a/one', error: denied }, { input: 'a/two', error: denied }],
    })
  })
})
