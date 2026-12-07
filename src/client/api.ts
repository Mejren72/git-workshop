import type { RepoState, Line } from '../shared/sim/engine.ts';

export interface LabSummary {
  completedAt: string | null;
  starts: number;
  resets: number;
  completions: number;
  step: number | null;
  steps: number;
  updatedAt: string | null;
}
export interface Progress {
  curriculumVersion: number;
  lessons: Record<string, string>;
  labs: Record<string, LabSummary>;
  quiz: Record<string, { attempts: number; correct: number; firstCorrect: boolean; lastCorrect: boolean }>;
  resume: { kind: 'lesson' | 'lab'; id: string; at: string } | null;
  diagnostic: { answers: Record<string, string>; recommended: string; chosen: string; at: string } | null;
}
export interface SavedLab {
  state: RepoState;
  step: number;
  mark: number;
  terminal: TermLine[];
  updatedAt: string;
}
export type TermLine = Line & { cmd?: boolean };

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  progress: () => req<Progress>('GET', '/api/progress'),
  completeLesson: (id: string) => req<Progress>('POST', `/api/lessons/${encodeURIComponent(id)}/complete`),
  quiz: (questionId: string, choiceId: string) =>
    req<{ correct: boolean; explanation: string; correctChoiceId: string }>('POST', '/api/quiz-attempts', { questionId, choiceId }),
  resume: (kind: 'lesson' | 'lab', id: string) => req<{ ok: true }>('PUT', '/api/resume', { kind, id }),
  diagnostic: (answers: Record<string, string>, chosenUnit?: string) =>
    req<NonNullable<Progress['diagnostic']>>('PUT', '/api/diagnostic', { answers, chosenUnit }),
  getLab: (id: string) => req<{ saved: SavedLab | null; completed: boolean }>('GET', `/api/labs/${encodeURIComponent(id)}`),
  saveLab: (id: string, body: { state: RepoState; step: number; mark: number; terminal: TermLine[] }) =>
    req<{ ok: true; completed: boolean; newlyCompleted: boolean }>('PUT', `/api/labs/${encodeURIComponent(id)}`, body),
  resetLab: (id: string) => req<{ ok: true }>('DELETE', `/api/labs/${encodeURIComponent(id)}`),
};
