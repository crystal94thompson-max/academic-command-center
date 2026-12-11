import { describe, expect, it } from 'vitest';
import { expandRecurrence, findConflicts } from './conflicts';

describe('conflicts', () => {
  it('expands weekly recurrences', () => {
    const occ = expandRecurrence(
      { frequency: 'weekly', daysOfWeek: [1, 3], startTime: '09:00', endTime: '10:15', startDate: '2026-09-07', endDate: '2026-09-20' },
      new Date(2026, 8, 1),
      new Date(2026, 9, 1),
    );
    expect(occ).toHaveLength(4);
    expect(occ[0].start.getDay()).toBe(1);
    expect(occ[0].start.getHours()).toBe(9);
  });

  it('handles overnight shifts', () => {
    const occ = expandRecurrence(
      { frequency: 'once', daysOfWeek: [], startTime: '22:00', endTime: '06:00', startDate: '2026-09-07' },
      new Date(2026, 8, 1),
      new Date(2026, 9, 1),
    );
    expect(occ[0].end.getDate()).toBe(8);
  });

  it('reports overlaps without changing anything', () => {
    const d = (h: number) => new Date(2026, 8, 7, h);
    const items = [
      { id: 'c', title: 'Class', kind: 'class', start: d(9), end: d(11) },
      { id: 'w', title: 'Work', kind: 'work', start: d(10), end: d(18) },
      { id: 'g', title: 'Gym', kind: 'exercise', start: d(18), end: d(19) },
    ];
    const snapshot = JSON.stringify(items);
    const c = findConflicts(items);
    expect(c).toHaveLength(1);
    expect(c[0].overlapMinutes).toBe(60);
    expect(JSON.stringify(items)).toBe(snapshot);
  });
});
