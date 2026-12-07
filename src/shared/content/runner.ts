import type { RepoState } from '../sim/engine.ts';
import type { Lab } from './types.ts';

// step: index of the current step (steps.length when complete); mark: ranTotal when that step started.
export interface LabProgress {
  step: number;
  mark: number;
}

export const ranSince = (s: RepoState, mark: number) => {
  const n = s.ranTotal - mark;
  return n > 0 ? s.ran.slice(-n) : [];
};

// Advance through every step whose goal the current state already meets.
export function advance(lab: Lab, s: RepoState, p: LabProgress): { progress: LabProgress; passed: string[] } {
  const passed: string[] = [];
  let progress = { ...p };
  while (progress.step < lab.steps.length && lab.steps[progress.step].check(s, ranSince(s, progress.mark))) {
    passed.push(lab.steps[progress.step].id);
    progress = { step: progress.step + 1, mark: s.ranTotal };
  }
  return { progress, passed };
}

export const startProgress = (s: RepoState): LabProgress => ({ step: 0, mark: s.ranTotal });
