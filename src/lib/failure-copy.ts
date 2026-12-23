import { ApiRequestError } from "./api";

/**
 * What to tell a student when a request fails. Nothing here hides a failure:
 * the server's own explanation is always shown, with a title that says what
 * kind of problem it is and whether trying again makes sense.
 */

export interface FailureCopy {
  title: string;
  body: string;
  /** True when another attempt could plausibly succeed. */
  retry: boolean;
}

/** Called for analyze requests (the grader) and transcribe requests (speech). */
export type Service = "grader" | "speech";

export function describeFailure(error: ApiRequestError, service: Service): FailureCopy {
  // Raised in the browser with no request behind it, so ahead of the status checks.
  if (error.code === "microphone") {
    return { title: "The microphone didn't open", body: error.message, retry: true };
  }
  if (error.status === 0) {
    return { title: "Couldn't reach the server", body: `${error.message} Check your connection and try again.`, retry: true };
  }
  if (error.status === 401) {
    return {
      title: "A passcode is needed",
      body: "Enter the passcode at the top of the page, then try again.",
      retry: true,
    };
  }
  switch (error.code) {
    case "rate_limited":
      return { title: "Too many requests", body: error.message, retry: false };
    case "grader_not_configured":
      return {
        title: "No grader is configured",
        body: "Whoever runs this deployment has not set a model key, so explanations cannot be checked yet.",
        retry: false,
      };
    case "grader_unreadable":
      return {
        title: "No point could be verified",
        body: `${error.message} A point is only shown when it can be tied to a real line of your explanation or your notes, so there is no report for this attempt.`,
        retry: true,
      };
    case "grader_timeout":
    case "stt_timeout":
      return { title: service === "grader" ? "The grader took too long" : "Transcription took too long", body: "Nothing was lost. Try again.", retry: true };
    case "grader_busy":
    case "stt_busy":
      return { title: "The service is busy", body: "Try again in a moment.", retry: true };
    case "grader_key_rejected":
    case "stt_key_rejected":
      return {
        title: "The key was rejected",
        body: "Whoever runs this deployment needs to fix its model key.",
        retry: false,
      };
    case "grader_not_paid":
      return { title: "The grader isn't available", body: error.message, retry: false };
    case "stt_not_paid":
      return { title: "Speech recognition isn't available", body: error.message, retry: false };
    case "too_large":
      return { title: "Too large", body: error.message, retry: false };
    default:
      return { title: "Something went wrong", body: error.message, retry: true };
  }
}

/**
 * True when sending the recording to the server again cannot help, so the
 * browser's own speech recognition is the way to keep talking. A blocked
 * microphone stops that recognizer too, so it does not count.
 */
export function browserSpeechIsWayOut(error: ApiRequestError): boolean {
  return error.code !== "microphone" && !describeFailure(error, "speech").retry;
}
