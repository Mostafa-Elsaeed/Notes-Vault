/** The mark and the name, above the forms that are shown before signing in. */
export function Logo() {
  return (
    <div className="login-logo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/quanta.svg" alt="" width={72} height={73} />
      <span>QUANTA</span>
    </div>
  );
}
