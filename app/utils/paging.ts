// PostgREST returns at most `max_rows` (1000 on Supabase) per request. Lists
// that must be complete, such as the shift log and its CSV export for an
// inspection, are read page by page.

export const PAGE_SIZE = 1000

/**
 * Reads pages until one comes back short, up to `maxRows`. `page` must
 * apply a stable order (with a unique tiebreaker) and `.range(from, to)`.
 * `truncated` tells the page that more rows exist than were read.
 */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null, error: unknown }>,
  maxRows = 20 * PAGE_SIZE,
  pageSize = PAGE_SIZE,
): Promise<{ rows: T[], truncated: boolean }> {
  const rows: T[] = []
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1)
    if (error) throw error
    const got = data ?? []
    rows.push(...got)
    if (got.length < pageSize) return { rows, truncated: false }
  }
  return { rows, truncated: true }
}
