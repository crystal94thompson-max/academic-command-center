import { useLiveQuery } from 'dexie-react-hooks';
import { countActive } from '../db/repository';

/** Live record counts; updates instantly whenever any module changes data. */
export function useCounts() {
  return useLiveQuery(countActive, []);
}
