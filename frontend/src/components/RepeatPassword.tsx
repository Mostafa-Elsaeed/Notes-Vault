import { useEffect, useRef, useState } from "react";
import { isMistyped, PASSWORDS_DIFFER } from "@/lib/password";

/** The second field for a new password. Its form cannot be sent until both are the same. */
export function RepeatPassword({ password }: { password: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [repeated, setRepeated] = useState("");
  useEffect(() => input.current?.setCustomValidity(repeated === password ? "" : PASSWORDS_DIFFER), [repeated, password]);
  const mistyped = isMistyped(password, repeated);

  return (
    <>
      <label>
        Repeat password
        <input
          ref={input}
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={mistyped}
          value={repeated}
          onChange={(e) => setRepeated(e.target.value)}
        />
      </label>
      {mistyped && (
        <p className="login-error" role="alert">
          {PASSWORDS_DIFFER}
        </p>
      )}
    </>
  );
}
