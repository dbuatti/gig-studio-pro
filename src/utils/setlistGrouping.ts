export function reorderById<T extends { id: string }>(
  items: T[],
  sourceId: string,
  destinationId: string,
): T[] {
  if (sourceId === destinationId) return items;

  const sourceIndex = items.findIndex((item) => item.id === sourceId);
  const destinationIndex = items.findIndex((item) => item.id === destinationId);
  if (sourceIndex === -1 || destinationIndex === -1) return items;

  const reordered = [...items];
  const [moved] = reordered.splice(sourceIndex, 1);
  reordered.splice(destinationIndex, 0, moved);
  return reordered;
}
