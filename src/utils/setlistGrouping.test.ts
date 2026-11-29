import { describe, expect, it } from 'vitest';
import { reorderById } from './setlistGrouping';

const items = [
  { id: 'a', name: 'A' },
  { id: 'b', name: 'B' },
  { id: 'c', name: 'C' },
];

describe('reorderById', () => {
  it('moves an item forward without duplicating or dropping songs', () => {
    expect(reorderById(items, 'a', 'c').map((item) => item.id)).toEqual(['b', 'c', 'a']);
  });

  it('moves an item backward', () => {
    expect(reorderById(items, 'c', 'a').map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });

  it('returns the original array for a no-op or unknown id', () => {
    expect(reorderById(items, 'a', 'a')).toBe(items);
    expect(reorderById(items, 'missing', 'a')).toBe(items);
  });
});
