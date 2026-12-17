/** Selection only, from the authorized snapshot. Never fetch a version by URL. */
export function initialPlan<T extends { id: string; validationStatus: string }>(
  documents: readonly T[], requested: string | null,
): T | undefined {
  const validated = (entry: T) => entry.validationStatus === 'validated';
  return documents.find((entry) => entry.id === requested && validated(entry))
    ?? documents.find(validated) ?? documents[0];
}
