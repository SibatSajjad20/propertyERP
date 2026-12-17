export function loginFailureMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message: unknown }).message)
        : "";
  const message = raw.trim();
  if (
    /failed to fetch|networkerror|network request failed|load failed|abort/i.test(message)
  ) {
    return "Could not reach the sign-in service. Check that the app is running and try again.";
  }
  if (/too many|try again/i.test(message)) {
    return message;
  }
  return "Invalid email or password.";
}
