"use client";

import { ArrowRight } from "@/components/ui/appIcons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Message } from "@/components/ui/Message";
import { api } from "@/lib/api";
import { AuthCard } from "./AuthCard";
import { DemoButton } from "./DemoButton";
import { EmailField } from "./EmailField";
import { OrLine } from "./FormCard";
import { NewPassword } from "./NewPassword";
import { useAuthOptions } from "./useAuthOptions";
import { useSubmit } from "./useSubmit";

export function RegisterForm() {
  const router = useRouter();
  const options = useAuthOptions();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit(async () => {
    await api.auth.register(email, password);
    await api.auth.login(email, password);
    router.replace("/");
  });

  if (options && !options.allowRegistration) {
    return (
      <AuthCard title="This server is private" intro="It takes no new accounts by itself. Ask its admin to make one for you.">
        <ButtonLink href="/login" variant="primary" size="large" wide>Sign in</ButtonLink>
        {options.demo && <DemoButton wide />}
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your account"
      intro="You get a vault of your own, which other users cannot open."
      onSubmit={submit}
      footer={<>Already have an account? <Link href="/login">Sign in</Link></>}
    >
      <EmailField autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      <NewPassword value={password} onChange={setPassword} />
      {error && <Message tone="error">{error}</Message>}
      <Button type="submit" variant="primary" size="large" wide busy={busy} iconEnd={<ArrowRight size={18} />}>Create account</Button>
      {options?.demo && (
        <>
          <OrLine>or look around first</OrLine>
          <DemoButton wide>Try the demo, no account needed</DemoButton>
        </>
      )}
    </AuthCard>
  );
}
