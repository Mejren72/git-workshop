import { DIAGNOSTIC } from './diagnostic.ts';
import { LABS } from './labs.ts';
import { LESSONS } from './lessons.ts';
import { REFERENCE } from './reference.ts';
import { CURRICULUM_VERSION, type Question } from './types.ts';
import { UNITS } from './units.ts';

export { CURRICULUM_VERSION, DIAGNOSTIC, LABS, LESSONS, REFERENCE, UNITS };
export type * from './types.ts';

// Every section of the source guide; the coverage map in docs/COVERAGE.md mirrors this list.
export const GUIDE_SECTIONS = [
  '§1', '§2', '§3', '§4', '§5', '§6', '§7', '§8', '§9', '§10', '§11', '§12', '§13', '§14', '§15',
  'A.rebase', 'A.interactive', 'A.cherry-pick', 'A.bisect', 'A.fork', 'A.strategies',
];

export const lessonById = new Map(LESSONS.map((l) => [l.id, l]));
export const labById = new Map(LABS.map((l) => [l.id, l]));
export const unitById = new Map(UNITS.map((u) => [u.id, u]));
export const lessonsInUnit = (unitId: string) => LESSONS.filter((l) => l.unitId === unitId);

export const questionById = new Map<string, Question>([
  ...LESSONS.map((l) => [l.check.id, l.check] as const),
  ...DIAGNOSTIC.map((q) => [q.id, q] as const),
]);

// Returns a list of problems; empty means valid. Run by tests, by the build and at server startup.
export function validateCurriculum(): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const unique = (id: string, what: string) => {
    if (!/^[a-z0-9][a-z0-9-.]*$/.test(id)) errors.push(`${what} id "${id}" is not a stable slug`);
    if (seen.has(id)) errors.push(`duplicate id "${id}" (${what})`);
    seen.add(id);
  };
  UNITS.forEach((u) => {
    unique(u.id, 'unit');
    u.labIds.forEach((id) => !labById.has(id) && errors.push(`unit ${u.id} lists unknown lab ${id}`));
  });
  for (const l of LESSONS) {
    unique(l.id, 'lesson');
    if (!unitById.has(l.unitId)) errors.push(`lesson ${l.id} has unknown unit ${l.unitId}`);
    if (!l.body.length || !l.outcome) errors.push(`lesson ${l.id} needs an outcome and a body`);
    if (l.practice.labId && !labById.has(l.practice.labId)) errors.push(`lesson ${l.id} practice links unknown lab ${l.practice.labId}`);
    l.sources.forEach((s) => !GUIDE_SECTIONS.includes(s) && errors.push(`lesson ${l.id} cites unknown section ${s}`));
  }
  for (const q of [...LESSONS.map((l) => l.check), ...DIAGNOSTIC]) {
    unique(q.id, 'question');
    if (q.choices.filter((c) => c.correct).length !== 1) errors.push(`question ${q.id} needs exactly one correct choice`);
    if (q.choices.some((c) => !c.why)) errors.push(`question ${q.id} needs an explanation for every choice`);
  }
  DIAGNOSTIC.forEach((q) => !unitById.has(q.unitId) && errors.push(`diagnostic ${q.id} has unknown unit`));
  for (const lab of LABS) {
    unique(lab.id, 'lab');
    if (!unitById.has(lab.unitId)) errors.push(`lab ${lab.id} has unknown unit`);
    lab.lessonIds.forEach((id) => !lessonById.has(id) && errors.push(`lab ${lab.id} links unknown lesson ${id}`));
    if (!lab.steps.length) errors.push(`lab ${lab.id} has no steps`);
    const stepIds = new Set(lab.steps.map((s) => s.id));
    if (stepIds.size !== lab.steps.length) errors.push(`lab ${lab.id} has duplicate step ids`);
  }
  for (const r of REFERENCE) {
    unique(r.id, 'reference');
    if (!lessonById.has(r.lessonId)) errors.push(`reference ${r.id} links unknown lesson ${r.lessonId}`);
  }
  const covered = new Set(LESSONS.flatMap((l) => l.sources));
  covered.add('§15'); // the cheat sheet is the reference page itself
  GUIDE_SECTIONS.forEach((s) => !covered.has(s) && errors.push(`guide section ${s} is not covered by any lesson`));
  return errors;
}
