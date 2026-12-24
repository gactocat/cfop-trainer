/** Why a video gives no solve. Apart from the reader, so the page need not load that. */
export type ReadProblem = 'too-short' | 'no-cube' | 'not-solved' | 'no-turns';

export class ReadError extends Error {
  problem: ReadProblem;
  constructor(problem: ReadProblem) {
    super(problem);
    this.name = 'ReadError';
    this.problem = problem;
  }
}

/** The shortest video read, seconds. */
export const SHORTEST_VIDEO = 3;
