/** A malformed counter is unavailable. Keep genuine zeroes in both profile reports. */
export function profileCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
