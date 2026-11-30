import type { MissionConfig } from './types';

// Original demonstration scenario; it does not reproduce the published missions.
export const MISSIONS: readonly MissionConfig[] = [{
  id: 'prototype',
  name: 'Operação piloto',
  values: 12,
  copiesPerValue: 4,
  redWires: 2,
  yellowWires: 2,
  mistakesAllowed: 3,
}];
