/** The value, or a failed test when it is missing: what a `!` would assume, checked. */
export function defined<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`expected ${what} to be set`);
  return value;
}
