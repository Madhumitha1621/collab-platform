/** True when PostgreSQL rejected a write because of a unique constraint (e.g. two simultaneous sign-ups). */
export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '23505';
}
