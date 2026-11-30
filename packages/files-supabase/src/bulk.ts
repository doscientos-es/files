import { FileStorageError } from '@doscientos/files-core'
import type { BulkResult } from '@doscientos/files-core'

import { asFileStorageError } from './storage-errors'

const DEFAULT_BULK_CONCURRENCY = 4

async function settleWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number | undefined,
  operation: string,
  run: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const limit = concurrency ?? DEFAULT_BULK_CONCURRENCY
  if (!Number.isInteger(limit) || limit < 1) {
    throw new FileStorageError(
      'invalid_options',
      operation,
      'Bulk concurrency must be a positive integer.',
    )
  }

  const results = new Array<PromiseSettledResult<R>>(items.length)
  let nextIndex = 0
  const worker = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++
      try {
        results[index] = { status: 'fulfilled', value: await run(items[index]!) }
      } catch (reason) {
        results[index] = { status: 'rejected', reason }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()))
  return results
}

export async function runBulk<T, R>(
  items: readonly T[],
  concurrency: number | undefined,
  batchOperation: string,
  itemOperation: string,
  run: (item: T) => Promise<R>,
): Promise<BulkResult<R>> {
  const settled = await settleWithConcurrency(items, concurrency, batchOperation, run)
  const result: BulkResult<R> = { succeeded: [], failed: [] }

  for (const [index, item] of settled.entries()) {
    if (item.status === 'fulfilled') result.succeeded.push(item.value)
    else
      result.failed.push({ input: items[index], error: asFileStorageError(item.reason, itemOperation) })
  }
  return result
}
