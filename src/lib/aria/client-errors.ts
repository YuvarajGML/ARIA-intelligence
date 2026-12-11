export const LOCAL_API_UNAVAILABLE_MESSAGE =
  "Cannot reach the ARIA server. Run `npm run dev` in the project folder, then open the URL Vite prints (usually http://localhost:5173).";

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (
    error instanceof TypeError &&
    /failed to fetch|networkerror|load failed/i.test(error.message)
  ) {
    return LOCAL_API_UNAVAILABLE_MESSAGE;
  }
  return error instanceof Error ? error.message : fallback;
}
