/**
 * Generic discriminated union for Server Actions and application service results.
 */
export type ActionResult<TData, TError = string> =
  { ok: true; data: TData } | { ok: false; error: TError };

/**
 * Standard pagination metadata for list responses.
 */
export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedResult<TItem> {
  items: TItem[];
  meta: PaginationMeta;
}
