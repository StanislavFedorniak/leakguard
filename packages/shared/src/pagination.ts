/** Response of every paginated list. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}
