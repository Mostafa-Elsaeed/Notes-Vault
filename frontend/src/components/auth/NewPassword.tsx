"use client";

import { Check } from "@/components/ui/appIcons";
import { useEffect, useRef, useState } from "react";
import { PasswordField } from "@/components/ui/PasswordField";
import { isMistyped, PASSWORD_RULES, passwordProblem, PASSWORDS_DIFFER } from "@/lib/password";
import styles from "./NewPassword.module.css";

/** A new password, typed twice. The rules tick themselves off, and the form can only be sent when all is well. */
export function NewPassword({ value, onChange }: { value: string; onChange: (password: string) => void }) {
  const first = useRef<HTMLInputElement>(null);
  const second = useRef<HTMLInputElement>(null);
  const [repeated, setRepeated] = useState("");
  useEffect(() => first.current?.setCustomValidity(passwordProblem(value) ?? ""), [value]);
  useEffect(() => second.current?.setCustomValidity(repeated === value ? "" : PASSWORDS_DIFFER), [repeated, value]);

  return (
    <>
      <PasswordField
        ref={first}
        required
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        hint={
          <ul className={styles.rules}>
            {PASSWORD_RULES.map((rule) => (
              <li key={rule.text} data-ok={rule.ok(value)}>
                <Check size={14} aria-hidden />
                {rule.text}
                {rule.ok(value) && <span className="visually-hidden">: done</span>}
              </li>
            ))}
          </ul>
        }
      />
      <PasswordField
        ref={second}
        label="Repeat password"
        required
        autoComplete="new-password"
        value={repeated}
        onChange={(e) => setRepeated(e.target.value)}
        error={isMistyped(value, repeated) ? PASSWORDS_DIFFER : null}
      />
    </>
  );
}
