import { cookies } from "next/headers";
import { Suspense } from "react";
import { Home } from "@/components/Home";
import { Landing } from "@/components/landing/Landing";
import { readOptions } from "@/lib/backend";

const AUTH_COOKIE = "notesvault.auth";

/** Who has signed in gets the app at once; everyone else the landing page, if the server has one. */
async function Start() {
  if ((await cookies()).has(AUTH_COOKIE)) return <Home />;
  const options = await readOptions();
  // Made here and not in the browser, so that search engines and link previews see it too.
  return <Home guest={options?.landing && !options.needsSetup ? <Landing options={options} /> : undefined} />;
}

export default function Page() {
  return (
    <Suspense fallback={<div className="app-loading">Loading…</div>}>
      <Start />
    </Suspense>
  );
}
