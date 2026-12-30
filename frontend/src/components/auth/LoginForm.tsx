"use client";

import { ArrowRight } from "@/components/ui/appIcons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Message } from "@/components/ui/Message";
import { PasswordField } from "@/components/ui/PasswordField";
import { api } from "@/lib/api";
import { AuthCard } from "./AuthCard";
import { DemoButton } from "./DemoButton";
import { EmailField } from "./EmailField";
import { OrLine } from "./FormCard";
import { useAuthOptions } from "./useAuthOptions";
import { useSubmit } from "./useSubmit";

export function LoginForm() {
  const router = useRouter();
  const options = useAuthOptions();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [stay, setStay] = useState(true);
  const { busy, error, submit } = useSubmit(
    async () => {
      await api.auth.login(email, password, stay);
      router.replace("/");
    },
    (e) => (e.status === 401 ? "Wrong email or password." : e.message),
  );

  return (
    <AuthCard
      title="Sign in to Quanta"
      intro="Your notes, whiteboards and PDFs are where you left them."
      onSubmit={submit}
      footer={
        options?.allowRegistration ? (
          <>No account yet? <Link href="/register">Create one</Link></>
        ) : (
          "Forgot your password? The admin of this server can give you a new one."
        )
      }
    >
      <EmailField autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      <PasswordField required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Checkbox checked={stay} onChange={setStay}>Keep me signed in on this device</Checkbox>
      {error && <Message tone="error">{error}</Message>}
      <Button type="submit" variant="primary" size="large" wide busy={busy} iconEnd={<ArrowRight size={18} />}>Sign in</Button>
      {options?.demo && (
        <>
          <OrLine>or look around first</OrLine>
          <DemoButton wide>Try the demo, no account needed</DemoButton>
        </>
      )}
    </AuthCard>
  );
}
