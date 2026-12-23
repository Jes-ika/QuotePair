/** Size limits for one check, shared by the server, the API route and the forms. */
export const LIMITS = {
  transcriptMin: 20,
  transcriptMax: 12_000,
  notesMin: 20,
  notesMax: 60_000,
  /**
   * Numbered lines of notes one check can grade. The grader answers with one
   * verdict per line at about 105 output tokens and 1.5 seconds each, so 30
   * lines is what fits one call and the request timeout. Longer notes must be
   * added as separate topics rather than graded partially without saying so.
   */
  notesMaxLines: 30,
  /** Shortest explanation worth sending, in characters, as told to the student. */
  titleMax: 200,
} as const;
