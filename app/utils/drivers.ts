// Drivers and their vehicles (driver_vehicle).

/** What to insert and delete to get from the current set of ids to the desired one. */
export function diffIds(current: readonly string[], desired: readonly string[]): { add: string[], remove: string[] } {
  const cur = new Set(current)
  const want = new Set(desired)
  return {
    add: [...want].filter(id => !cur.has(id)),
    remove: [...cur].filter(id => !want.has(id)),
  }
}

/**
 * A label for a staff member. The schema has no staff names or emails yet
 * (staff management is a later step), so others are told apart by the start
 * of their user id.
 */
export function staffLabel(userId: string, ownUserId: string | null, labels: { you: string, driver: string }): string {
  if (userId === ownUserId) return labels.you
  return `${labels.driver} ${userId.slice(0, 8)}`
}

/**
 * A staff member's name where the console knows it (checklist records keep
 * a copy of the person's display name), else the label above.
 */
export function personLabel(
  userId: string | null,
  names: ReadonlyMap<string, string>,
  ownUserId: string | null,
  labels: { you: string, driver: string, unknown: string },
): string {
  if (!userId) return labels.unknown
  const name = names.get(userId)
  if (name) return userId === ownUserId ? `${name} (${labels.you})` : name
  return staffLabel(userId, ownUserId, labels)
}
