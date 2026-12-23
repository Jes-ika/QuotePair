/** Size limits for one check, shared by the server, the API route and the forms. */
export const LIMITS = {
  transcriptMin: 20,
  transcriptMax: 12_000,
  notesMin: 20,
  notesMax: 60_000,
  /** Shortest explanation worth sending, in characters, as told to the student. */
  titleMax: 200,
} as const;
