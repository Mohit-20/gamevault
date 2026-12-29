const DEFAULT_PAGE_SIZE = 1000;
const DEFAULT_MAX_PAGES = 50;

export interface PaginatedQueryResult<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
}

/**
 * Fetches all rows from a Supabase PostgREST query across 1,000-row API pages.
 *
 * Supabase defaults `max_rows = 1000`, so a single unpaginated `.select()`
 * silently truncates achievements/user_achievements once a player crosses
 * 1,000 combined rows. Callers should pass a query ordered deterministically
 * (e.g. `.order("id", { ascending: true })`) to avoid skipped or duplicated rows.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PaginatedQueryResult<T>>,
  pageSize: number = DEFAULT_PAGE_SIZE,
  maxPages: number = DEFAULT_MAX_PAGES
): Promise<{ data: T[]; error: { message: string; code?: string } | null; truncated: boolean }> {
  const rows: T[] = [];

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);

    if (error) {
      return { data: rows, error, truncated: false };
    }

    const batch = data ?? [];
    rows.push(...batch);

    if (batch.length < pageSize) {
      return { data: rows, error: null, truncated: false };
    }
  }

  return { data: rows, error: null, truncated: true };
}
