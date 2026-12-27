export const PASSWORDS_DIFFER = "The two passwords are not the same.";

/** Whether to say it while the second password is typed: not as long as it can still become the same. */
export function isMistyped(password: string, repeated: string) {
  return !password.startsWith(repeated);
}
