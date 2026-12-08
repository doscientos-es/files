import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createSupabaseFileStorage } from '../src'

function fixture() {
  const bucket = {
    upload: vi.fn(),
    createSignedUploadUrl: vi.fn(),
    createSignedUrl: vi.fn(),
    download: vi.fn(),
    remove: vi.fn(),
    list: vi.fn(),
    listV2: vi.fn(),
    move: vi.fn(),
    getPublicUrl: vi.fn(),
  }
  const from = vi.fn(() => bucket)
  const client = { storage: { from } } as unknown as SupabaseClient
  return {
    bucket,
    from,
    storage: createSupabaseFileStorage(client, {
      bucket: 'tenant-fixture',
      defaultSignedUrlExpiry: 45,
    }),
  }
}

class FakeXMLHttpRequest {
  static instances: FakeXMLHttpRequest[] = []
  upload = {
    onprogress: null as
      | ((event: { loaded: number; total: number; lengthComputable: boolean }) => void)
      | null,
  }
  status = 200
  body: unknown
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  open = vi.fn()
  setRequestHeader = vi.fn()
  send = vi.fn((body: unknown) => {
    this.body = body
  })
  abort = vi.fn(() => this.onabort?.())

  constructor() {
    FakeXMLHttpRequest.instances.push(this)
  }
}

afterEach(() => {
  FakeXMLHttpRequest.instances = []
  vi.unstubAllGlobals()
})

describe('Supabase Storage adapter', () => {
  it('uses the supplied client and bucket and does not overwrite uploads by default', async () => {
    const { bucket, from, storage } = fixture()
    bucket.upload.mockResolvedValue({ data: { path: 'a/first.pdf' }, error: null })
    const body = new Uint8Array([1, 2])
    const result = await storage.upload({
      path: 'a/first.pdf',
      body,
      contentType: 'application/pdf',
    })
    expect(from).toHaveBeenCalledWith('tenant-fixture')
    expect(bucket.upload).toHaveBeenCalledWith(
      'a/first.pdf',
      body,
      expect.objectContaining({ upsert: false, contentType: 'application/pdf' }),
    )
    expect(result).toMatchObject({
      path: 'a/first.pdf',
      file: { name: 'first.pdf', bucket: 'tenant-fixture', contentType: 'application/pdf' },
    })
  })

  it('exposes Supabase object history without changing the normal storage API', async () => {
    const { bucket, storage } = fixture()
    bucket.listV2
      .mockResolvedValueOnce({
        data: {
          objects: [
            {
              name: 'report.pdf',
              key: 'a/report.pdf',
              version: 'current-id',
              archived_at: null,
              is_delete_marker: false,
              is_versioned: true,
            },
          ],
          folders: [],
          hasNext: true,
          nextCursor: 'page-2',
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          objects: [
            {
              name: 'report.pdf',
              version: 'old-id',
              archived_at: '2026-12-07T10:00:00.000Z',
              is_delete_marker: false,
              is_versioned: true,
            },
          ],
          folders: [],
          hasNext: false,
        },
        error: null,
      })
    bucket.download.mockResolvedValue({ data: new Blob(['old']), error: null })
    bucket.createSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://signed.example.test/old' },
      error: null,
    })
    bucket.move.mockResolvedValue({ data: { message: 'Successfully moved' }, error: null })

    await expect(storage.objectVersions?.listVersions('a/report.pdf')).resolves.toMatchObject([
      { path: 'a/report.pdf', versionId: 'current-id', isCurrent: true },
      { path: 'a/report.pdf', versionId: 'old-id', isCurrent: false },
    ])
    await expect(storage.objectVersions?.downloadVersion('a/report.pdf', 'old-id')).resolves.toMatchObject({
      name: 'report.pdf',
    })
    await expect(
      storage.objectVersions?.getDownloadUrlForVersion('a/report.pdf', 'old-id'),
    ).resolves.toMatchObject({ url: 'https://signed.example.test/old' })
    await expect(storage.objectVersions?.recoverVersion('a/report.pdf', 'old-id')).resolves.toMatchObject({
      path: 'a/report.pdf',
    })
    const options = {
      prefix: 'a/report.pdf',
      exactMatch: true,
      noncurrentVersions: 'include',
      deleteMarkers: 'include',
    }
    expect(bucket.listV2).toHaveBeenCalledTimes(2)
    expect(bucket.listV2).toHaveBeenNthCalledWith(1, options)
    expect(bucket.listV2).toHaveBeenNthCalledWith(2, { ...options, cursor: 'page-2' })
    expect(bucket.move).toHaveBeenCalledWith('a/report.pdf', 'a/report.pdf', {
      sourceVersionId: 'old-id',
    })
  })

  it('does not expose unaddressable objects as versions', async () => {
    const { bucket, storage } = fixture()
    bucket.listV2.mockResolvedValue({
      data: {
        objects: [{ name: 'report.pdf', is_versioned: false }],
        folders: [],
        hasNext: false,
      },
      error: null,
    })

    await expect(storage.objectVersions?.listVersions('a/report.pdf')).resolves.toEqual([])
  })

  it('fails instead of looping on a repeated version cursor', async () => {
    const { bucket, storage } = fixture()
    bucket.listV2.mockResolvedValue({
      data: { objects: [], folders: [], hasNext: true, nextCursor: 'same-page' },
      error: null,
    })

    await expect(storage.objectVersions?.listVersions('a/report.pdf')).rejects.toMatchObject({
      operation: 'list_object_versions',
    })
    expect(bucket.listV2).toHaveBeenCalledTimes(2)
  })

  it('uses a signed browser upload when progress is requested and reports byte progress', async () => {
    const { bucket, storage } = fixture()
    bucket.createSignedUploadUrl.mockResolvedValue({
      data: { signedUrl: 'https://signed.example.test/upload?token=opaque', path: 'a/first.pdf' },
      error: null,
    })
    vi.stubGlobal('XMLHttpRequest', FakeXMLHttpRequest)
    const progress: unknown[] = []
    const upload = storage.upload(
      {
        path: 'a/first.pdf',
        body: new Blob(['contents'], { type: 'application/pdf' }),
        metadata: { label: 'Private document' },
        upsert: true,
      },
      { onProgress: (event) => progress.push(event) },
    )
    await Promise.resolve()
    const request = FakeXMLHttpRequest.instances[0]!
    request.upload.onprogress?.({ loaded: 5, total: 10, lengthComputable: true })
    request.onload?.()

    await expect(upload).resolves.toMatchObject({ path: 'a/first.pdf' })
    expect(bucket.createSignedUploadUrl).toHaveBeenCalledWith('a/first.pdf', { upsert: true })
    expect(bucket.upload).not.toHaveBeenCalled()
    expect(request.open).toHaveBeenCalledWith(
      'PUT',
      'https://signed.example.test/upload?token=opaque',
    )
    expect(request.setRequestHeader).toHaveBeenCalledWith('x-upsert', 'true')
    expect(request.body).toBeInstanceOf(FormData)
    expect((request.body as FormData).get('metadata')).toBe('{"label":"Private document"}')
    expect(progress).toEqual([{ loadedBytes: 5, totalBytes: 10, percentage: 50 }])
  })

  it('aborts the browser transfer and returns a typed cancellation error', async () => {
    const { bucket, storage } = fixture()
    bucket.createSignedUploadUrl.mockResolvedValue({
      data: { signedUrl: 'https://signed.example.test/upload?token=opaque', path: 'a/file.txt' },
      error: null,
    })
    vi.stubGlobal('XMLHttpRequest', FakeXMLHttpRequest)
    const controller = new AbortController()
    const upload = storage.upload(
      { path: 'a/file.txt', body: new Uint8Array([1]) },
      { signal: controller.signal },
    )
    await Promise.resolve()
    const request = FakeXMLHttpRequest.instances[0]!
    controller.abort()

    await expect(upload).rejects.toMatchObject({
      name: 'FileStorageError',
      code: 'aborted',
      operation: 'upload',
    })
    expect(request.abort).toHaveBeenCalledOnce()
    expect(bucket.upload).not.toHaveBeenCalled()
  })

  it('rejects pre-aborted uploads before creating a signed URL', async () => {
    const { bucket, storage } = fixture()
    const controller = new AbortController()
    controller.abort()

    await expect(
      storage.upload(
        { path: 'a/file.txt', body: new Uint8Array([1]) },
        { signal: controller.signal },
      ),
    ).rejects.toMatchObject({ code: 'aborted' })
    expect(bucket.createSignedUploadUrl).not.toHaveBeenCalled()
    expect(bucket.upload).not.toHaveBeenCalled()
  })

  it('uses signed URLs for private reads/previews with explicit purpose and short expiry', async () => {
    const { bucket, storage } = fixture()
    bucket.createSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://signed.example.test/object' },
      error: null,
    })
    await expect(
      storage.getDownloadUrl('a/report.pdf', { download: 'document.pdf' }),
    ).resolves.toMatchObject({
      url: 'https://signed.example.test/object',
      expiresAt: expect.any(Date),
    })
    expect(bucket.createSignedUrl).toHaveBeenNthCalledWith(1, 'a/report.pdf', 45, {
      download: 'document.pdf',
    })
    await storage.getPreviewUrl('a/photo.png', { width: 240, resize: 'contain' })
    expect(bucket.createSignedUrl).toHaveBeenNthCalledWith(
      2,
      'a/photo.png',
      45,
      expect.objectContaining({
        transform: expect.objectContaining({ width: 240, resize: 'contain' }),
      }),
    )
    expect(bucket.getPublicUrl).not.toHaveBeenCalled()
  })

  it('returns partial success when individual downloads fail', async () => {
    const { bucket, storage } = fixture()
    const forbidden = new Error('not authorized')
    bucket.download.mockResolvedValueOnce({
      data: new Blob(['ok'], { type: 'text/plain' }),
      error: null,
    })
    bucket.download.mockResolvedValueOnce({ data: null, error: forbidden })
    await expect(storage.downloadMany(['a/okay.txt', 'a/inaccessible.txt'])).resolves.toMatchObject(
      {
        succeeded: [{ name: 'okay.txt', contentType: 'text/plain' }],
        failed: [
          {
            input: 'a/inaccessible.txt',
            error: expect.objectContaining({
              name: 'FileStorageError',
              code: 'provider_error',
              cause: forbidden,
            }),
          },
        ],
      },
    )
  })

  it('keeps ordered successful signed URLs and records the failed input without widening access', async () => {
    const { bucket, storage } = fixture()
    const denied = new Error('not authorized')
    bucket.createSignedUrl.mockImplementation(async (path: string) => {
      if (path.includes('denied')) return { data: null, error: denied }
      return { data: { signedUrl: `https://signed.example.test/${path}` }, error: null }
    })
    const result = await storage.getDownloadUrls(['a/one', 'a/denied', 'a/three'], {
      concurrency: 2,
      download: true,
      expiresIn: 30,
    })
    expect(result.succeeded.map(({ url }) => url)).toEqual([
      'https://signed.example.test/a/one',
      'https://signed.example.test/a/three',
    ])
    expect(result.failed).toMatchObject([
      {
        input: 'a/denied',
        error: { name: 'FileStorageError', code: 'provider_error', cause: denied },
      },
    ])
    expect(bucket.createSignedUrl).toHaveBeenCalledWith('a/one', 30, { download: true })
    expect(bucket.getPublicUrl).not.toHaveBeenCalled()
  })

  it('normalizes nullable provider metadata to the neutral file contract', async () => {
    const { bucket, storage } = fixture()
    bucket.list.mockResolvedValue({
      data: [
        {
          name: 'one.pdf',
          metadata: { mimetype: 'application/pdf', size: 12, publicLabel: 'Report' },
        },
        { name: 'other.pdf', metadata: null },
      ],
      error: null,
    })
    await expect(storage.list({ prefix: 'folder' })).resolves.toMatchObject([
      {
        path: 'folder/one.pdf',
        size: 12,
        contentType: 'application/pdf',
        metadata: { mimetype: 'application/pdf', publicLabel: 'Report' },
      },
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
      succeeded: [],
      failed: [
        {
          input: 'a/one',
          error: expect.objectContaining({
            name: 'FileStorageError',
            code: 'provider_error',
            cause: denied,
          }),
        },
        {
          input: 'a/two',
          error: expect.objectContaining({
            name: 'FileStorageError',
            code: 'provider_error',
            cause: denied,
          }),
        },
      ],
    })
  })

  it('validates configured upload policies and safe paths before calling storage', async () => {
    const bucket = {
      upload: vi.fn(),
      createSignedUrl: vi.fn(),
      download: vi.fn(),
      remove: vi.fn(),
      list: vi.fn(),
      getPublicUrl: vi.fn(),
    }
    const client = { storage: { from: vi.fn(() => bucket) } } as unknown as SupabaseClient
    const storage = createSupabaseFileStorage(client, {
      bucket: 'tenant-fixture',
      validation: { maxSize: 2, allowEmpty: false },
    })
    await expect(
      storage.upload({ path: 'a/large.pdf', body: new Uint8Array([1, 2, 3]) }),
    ).rejects.toMatchObject({ name: 'FileStorageError', code: 'invalid_file' })
    await expect(storage.download('../private.txt')).rejects.toMatchObject({
      name: 'FileStorageError',
      code: 'invalid_path',
    })
    expect(bucket.upload).not.toHaveBeenCalled()
    expect(bucket.download).not.toHaveBeenCalled()
  })

  it('preserves structured validation issues on typed upload errors', async () => {
    const bucket = {
      upload: vi.fn(),
      createSignedUrl: vi.fn(),
      download: vi.fn(),
      remove: vi.fn(),
      list: vi.fn(),
      getPublicUrl: vi.fn(),
    }
    const client = { storage: { from: vi.fn(() => bucket) } } as unknown as SupabaseClient
    const storage = createSupabaseFileStorage(client, {
      bucket: 'tenant-fixture',
      validation: { maxSize: 1, allowEmpty: false },
    })

    await expect(
      storage.upload({ path: 'a/large.pdf', body: new Uint8Array([1, 2]) }),
    ).rejects.toMatchObject({
      name: 'FileStorageError',
      code: 'invalid_file',
      details: {
        issues: [{ code: 'file_too_large', field: 'size', params: { actualSize: 2, maxSize: 1 } }],
      },
    })
    expect(bucket.upload).not.toHaveBeenCalled()
  })

  it('limits concurrent bulk uploads and preserves per-item outcomes', async () => {
    const { bucket, storage } = fixture()
    let active = 0
    let peak = 0
    bucket.upload.mockImplementation(async (path: string) => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 2))
      active -= 1
      if (path.includes('failed')) return { data: null, error: new Error('provider rejected') }
      return { data: { path }, error: null }
    })

    const inputs = ['one', 'failed', 'three', 'four', 'five'].map((name) => ({
      path: `a/${name}.txt`,
      body: new Uint8Array([1]),
    }))
    const result = await storage.uploadMany(inputs, { concurrency: 2 })

    expect(peak).toBe(2)
    expect(result.succeeded.map((item) => item.path)).toEqual([
      'a/one.txt',
      'a/three.txt',
      'a/four.txt',
      'a/five.txt',
    ])
    expect(result.failed).toMatchObject([
      { input: inputs[1], error: { name: 'FileStorageError', code: 'provider_error' } },
    ])
  })

  it('rejects invalid bulk concurrency before starting any operation', async () => {
    const { bucket, storage } = fixture()
    await expect(
      storage.uploadMany([{ path: 'a/file.txt', body: new Uint8Array([1]) }], { concurrency: 0 }),
    ).rejects.toMatchObject({ name: 'FileStorageError', code: 'invalid_options' })
    expect(bucket.upload).not.toHaveBeenCalled()
  })

  it('keeps invalid paths isolated in bulk removals', async () => {
    const { bucket, storage } = fixture()
    bucket.remove.mockResolvedValue({ data: [{ name: 'valid.txt' }], error: null })
    await expect(storage.removeMany(['a/valid.txt', '../private.txt'])).resolves.toMatchObject({
      succeeded: ['valid.txt'],
      failed: [
        { input: '../private.txt', error: { name: 'FileStorageError', code: 'invalid_path' } },
      ],
    })
    expect(bucket.remove).toHaveBeenCalledWith(['a/valid.txt'])
  })
})
