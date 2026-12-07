// Versioned curriculum schema. IDs are stable: progress in SQLite refers to them.
import type { RepoState } from '../sim/engine.ts';

export const CURRICULUM_VERSION = 1;

// Inline text supports `code`, **bold** and [label](#/route) links. It is rendered as React nodes, never as HTML.
export type Block =
  | { t: 'p'; text: string }
  | { t: 'cmd'; code: string; note?: string } // copyable commands
  | { t: 'pre'; code: string } // example output or file contents, not meant to be run
  | { t: 'list'; items: string[] }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'note'; tone: 'tip' | 'warn' | 'sim'; text: string };

export interface Choice {
  id: string;
  text: string;
  correct?: boolean;
  why: string;
}

export interface Question {
  id: string;
  prompt: string;
  choices: Choice[];
}

export interface Lesson {
  id: string;
  unitId: string;
  title: string;
  outcome: string;
  minutes: number;
  sources: string[]; // guide sections, e.g. "§9", "A.rebase"
  body: Block[];
  practice: { text: string; commands?: string[]; labId?: string };
  check: Question;
}

export interface Unit {
  id: string;
  number: number;
  title: string;
  summary: string;
  elective?: boolean;
  labIds: string[];
}

export interface LabStep {
  id: string;
  title: string;
  instruction: string;
  hints: string[];
  // Passes when the repository state (and commands run since the step started) show the goal is met,
  // so any equivalent supported command sequence passes.
  check: (s: RepoState, ranSinceStep: string[]) => boolean;
  success: string;
}

export interface Lab {
  id: string;
  unitId: string;
  title: string;
  summary: string;
  lessonIds: string[];
  fixture: () => RepoState;
  steps: LabStep[];
  wrapUp: string;
}

export interface RefEntry {
  id: string;
  kind: 'command' | 'error';
  category: string;
  task: string; // what you want to do, or the error message
  command: string; // the command, or the fix
  detail?: string; // cause for errors, notes for commands
  lessonId: string;
}

export interface DiagnosticQuestion extends Question {
  unitId: string; // recommended when this answer is wrong
}
