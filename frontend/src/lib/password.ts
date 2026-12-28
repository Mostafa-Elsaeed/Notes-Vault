export const PASSWORDS_DIFFER = "The two passwords are not the same.";

/** Whether to say it while the second password is typed: not as long as it can still become the same. */
export function isMistyped(password: string, repeated: string) {
  return !password.startsWith(repeated);
}

/** What the server asks of a password (ASP.NET Core Identity, see AuthSetup.cs). */
export const PASSWORD_RULES: { text: string; ok: (password: string) => boolean }[] = [
  { text: "8 characters", ok: (p) => p.length >= 8 },
  { text: "Upper case letter", ok: (p) => /[A-Z]/.test(p) },
  { text: "Lower case letter", ok: (p) => /[a-z]/.test(p) },
  { text: "Digit", ok: (p) => /[0-9]/.test(p) },
  { text: "Symbol", ok: (p) => /[^A-Za-z0-9]/.test(p) },
];

/** null when the password is fine. */
export function passwordProblem(password: string) {
  const missing = PASSWORD_RULES.filter((r) => !r.ok(password)).map((r) => r.text.toLowerCase());
  return missing.length ? `Still missing: ${missing.join(", ")}.` : null;
}
