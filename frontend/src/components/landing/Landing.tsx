import { Download } from "lucide-react";
import { SitePage } from "@/components/site/SitePage";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CopyBox } from "@/components/ui/CopyBox";
import { Keys } from "@/components/ui/Keys";
import type { AuthOptions } from "@/lib/api";
import { ANDROID_APP, CLOUDCODES, DOCS, GITHUB } from "@/lib/links";
import { COMPOSE, FEATURES, KEYS } from "./content";
import { Examples } from "./Examples";
import styles from "./Landing.module.css";
import { Section } from "./Section";
import { WaysIn } from "./WaysIn";

/** What visitors see first: what Quanta is, what can be made with it, and how to get it. */
export function Landing({ options }: { options: AuthOptions }) {
  return (
    <SitePage
      links={
        <>
          <a href="#examples">Examples</a>
          <a href="#features">Features</a>
          <a href="#install">Install</a>
          <a href={GITHUB} target="_blank" rel="noopener">GitHub</a>
        </>
      }
      actions={<ButtonLink href="/login">Sign in</ButtonLink>}
    >
      <section className={styles.hero}>
        <div className={styles.pitch}>
          <h1>Your notes, whiteboards and PDFs, on a server you own</h1>
          <p>
            Quanta is an open-source knowledge base for you, your family or your team. It runs in one Docker container and opens in
            any browser, on a phone, tablet or computer.
          </p>
          <WaysIn options={options} />
          <small>
            {options.demo && "The demo needs no account and is deleted after 24 hours. "}
            Developed by <a href={CLOUDCODES} target="_blank" rel="noopener">CloudCodes</a>, free to host yourself.
          </small>
        </div>
        <picture>
          <source media="(max-width: 600px)" srcSet="/landing/phone-note.webp" width={780} height={1600} />
          <img src="/landing/devices.webp" alt="Quanta on a computer, a tablet and a phone" width={1660} height={800} fetchPriority="high" />
        </picture>
      </section>

      <Section id="examples" title="What you can make with it">
        <Examples />
      </Section>

      <Section id="features" title="Everything is part of the app" intro="The admin of a server can turn each part on and off.">
        <div className={styles.features}>
          {FEATURES.map((group) => (
            <div key={group.title}>
              <h3>{group.title}</h3>
              <ul>
                {group.items.map(({ icon, name, text }) => (
                  <li key={name}>
                    {icon}
                    <div>
                      <strong>{name}</strong>
                      <p>{text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section title="At home on every device">
        <div className={styles.devices}>
          <Card>
            <h3>Hands on the keyboard</h3>
            <p>Every command can have its own shortcut. Hold <kbd>Alt</kbd> to see them all.</p>
            <dl className={styles.keys}>
              {KEYS.map(({ keys, does }) => (
                <div key={does}>
                  <dt>{does}</dt>
                  <dd><Keys keys={keys} /></dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card className={styles.phone}>
            <div>
              <h3>Made for touch and pen</h3>
              <p>Pull a note down for the commands. Hold a file for its menu. The Android app adds sign-in with your fingerprint.</p>
              <ButtonLink href={ANDROID_APP} icon={<Download size={18} />}>Download the Android app</ButtonLink>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/landing/phone-board.webp" alt="A whiteboard on a phone" width={780} height={1600} loading="lazy" />
          </Card>
        </div>
      </Section>

      <Section id="install" title="Run your own">
        <Card tone="accent" className={styles.install}>
          <div>
            <ol>
              <li>Save this file on a computer with Docker.</li>
              <li>Run <code>docker compose up -d</code>.</li>
              <li>Open port 3000 and create the admin account with the token from the log.</li>
            </ol>
            <p>Your notes stay in one folder on your disk. The app works without internet, too.</p>
            <div className={styles.links}>
              <ButtonLink href={DOCS} variant="primary">Read the guide</ButtonLink>
              <ButtonLink href={GITHUB}>Source code on GitHub</ButtonLink>
            </div>
          </div>
          <CopyBox title="docker-compose.yml" text={COMPOSE} />
        </Card>
      </Section>
    </SitePage>
  );
}
