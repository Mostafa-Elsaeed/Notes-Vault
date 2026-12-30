"use client";

// The five daily prayers as habits: where the user is, how the times are worked out, and the minutes of their own mosque.

import { MapPin } from "@/components/ui/appIcons";
import { useMemo, useState } from "react";
import { Select } from "@/components/ui/Select";
import { isoDay } from "@/lib/days";
import { addPrayers, changePrayers, MOST_ADJUST, PRAYER_NAMES, type PrayerChoices, readPrayers } from "@/lib/prayers/habits";
import { placeOfZone, readCountries, usualFor } from "@/lib/prayers/places";
import { METHODS, type MethodId, PRAYERS, prayerTimes } from "@/lib/prayers/times";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { useVaultSettings } from "./hooks";
import { Setting, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const HERE = "My location";
const methods = Object.entries(METHODS).map(([value, { name }]) => ({ value: value as MethodId, label: name }));
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const offsetNow = (timeZone: string) => new Date().toLocaleString("en", { timeZone, timeZoneName: "longOffset" }).split(" ").at(-1);

/** Only about a kilometre is kept: it makes no difference for the times, and the file is in the vault. */
const locate = () =>
  new Promise<{ lat: number; lng: number }>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This device does not tell where it is. Choose a city."));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: Math.round(coords.latitude * 100) / 100, lng: Math.round(coords.longitude * 100) / 100 }),
      () => reject(new Error("The location was not given. Allow it for this site, or choose a city.")),
      { timeout: 15_000, maximumAge: 60 * 60 * 1000 },
    );
  });

export function PrayerSettings() {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const text = useVaultSettings(vault, TASK_SETTINGS);
  const saved = useMemo(() => readPrayers(text), [text]);
  const countries = useMemo(() => readCountries(), []);
  /** Before the first time, nothing is written until the user has seen the times. */
  const [draft, setDraft] = useState<PrayerChoices | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = draft ?? (saved?.on ? saved : null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const begin = () => {
    const { country, city } = placeOfZone(countries, deviceZone());
    setDraft(saved ?? { on: false, country: country.code, city: city.name, lat: city.lat, lng: city.lng, zone: city.zone, ...usualFor(country.code) });
  };
  const change = (patch: Partial<PrayerChoices>) => {
    const next = { ...chosen!, ...patch };
    if (draft) setDraft(next);
    // The times in the habits follow: see TaskKeeper.
    else void run(() => changePrayers(vault, next));
  };
  const start = () =>
    run(async () => {
      const next = { ...draft!, on: true };
      const added = await addPrayers({ vault, saves }, next);
      await changePrayers(vault, next);
      setDraft(null);
      ws.notice(added ? "The prayers are on the habits page, with the times of today." : "The prayers that are there have the times of each day again.");
    });
  const stop = () => {
    if (draft) return setDraft(null);
    void run(async () => {
      await changePrayers(vault, { ...saved!, on: false });
      ws.notice("The prayers stay on the habits page, with the times of today. Delete them there if you do not want them.");
    });
  };

  return (
    <>
      <Setting name="Prayer times" description="Adds the five daily prayers as habits: Fajr, Dhuhr, Asr, Maghrib and Isha. Their times are worked out on this device for each day and your city, and they remind you like other habits.">
        <Toggle label="Prayer times" value={!!chosen} onChange={(on) => !busy && (on ? begin() : stop())} />
      </Setting>
      {chosen && (
        <PrayerPlace key={chosen.country} chosen={chosen} countries={countries} busy={busy} onChange={change} onLocate={() => void run(async () => change({ ...(await locate()), city: HERE, zone: deviceZone() }))} />
      )}
      {draft && (
        <div className="setting-actions">
          <button className="mod-cta" disabled={busy} onClick={() => void start()}>
            Add the prayers to my habits
          </button>
        </div>
      )}
    </>
  );
}

interface PlaceProps {
  chosen: PrayerChoices;
  countries: ReturnType<typeof readCountries>;
  busy: boolean;
  onChange: (patch: Partial<PrayerChoices>) => void;
  onLocate: () => void;
}
function PrayerPlace({ chosen, countries, busy, onChange, onLocate }: PlaceProps) {
  const cities = countries.find((c) => c.code === chosen.country)?.cities ?? [];
  const times = useMemo(() => prayerTimes(isoDay(new Date()), chosen), [chosen]);
  const at = (code: string, name?: string) => {
    const all = countries.find((c) => c.code === code)!.cities;
    const { name: city, ...place } = all.find((c) => c.name === name) ?? all[0];
    return { country: code, city, ...place };
  };
  const names = [...new Set([...cities.map((c) => c.name), chosen.city])];
  return (
    <div className="prayers">
      <Setting name="Country">
        <Select aria-label="Country" value={chosen.country} disabled={busy} options={countries.map((c) => ({ value: c.code, label: c.name }))} onChange={(code) => onChange({ ...at(code), ...usualFor(code) })} />
      </Setting>
      <Setting name="City" description="Take the nearest one, or your location when it is far away. Your location stays in this vault, and only to about a kilometre.">
        <Select aria-label="City" value={chosen.city} disabled={busy} options={names.map((name) => ({ value: name, label: name }))} onChange={(name) => onChange(at(chosen.country, name))} />
        <button className="mod-icon-text" disabled={busy} onClick={onLocate}>
          <MapPin size={16} /> Use my location
        </button>
      </Setting>
      <Setting name="Method" description="Which authority's rules are used for Fajr and Isha. The usual one of the country is chosen first.">
        <Select aria-label="Method" value={chosen.method} disabled={busy} options={methods} onChange={(method) => onChange({ method })} />
      </Setting>
      <Setting name="Asr" description="Hanafis pray it later than the other schools.">
        <Select
          aria-label="Asr"
          value={chosen.hanafi ? "hanafi" : "usual"}
          disabled={busy}
          options={[
            { value: "usual", label: "Shafi, Maliki, Hanbali" },
            { value: "hanafi", label: "Hanafi" },
          ]}
          onChange={(school) => onChange({ hanafi: school === "hanafi" })}
        />
      </Setting>
      <table className="prayer-times">
        <thead>
          <tr>
            <th>Today</th>
            <th>Time</th>
            <th>Add minutes</th>
          </tr>
        </thead>
        <tbody>
          {PRAYERS.map((p) => (
            <tr key={p}>
              <td>{PRAYER_NAMES[p]}</td>
              <td>{times[p]}</td>
              <td>
                <Minutes key={chosen.adjust?.[p] ?? 0} label={`Minutes to add to ${PRAYER_NAMES[p]}`} value={chosen.adjust?.[p] ?? 0} onChange={(n) => onChange({ adjust: { ...chosen.adjust, [p]: n } })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="setting-item-description">Compare them with your mosque, whose times can be some minutes apart. Add minutes here to have the same, or less than 0 for earlier.</p>
      {offsetNow(chosen.zone) !== offsetNow(deviceZone()) && <p className="setting-error">The clock of this device is not that of {chosen.city}. Reminders come at these times on the clock of the device.</p>}
    </div>
  );
}

function Minutes({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState(String(value));
  const save = () => {
    const n = Math.max(-MOST_ADJUST, Math.min(MOST_ADJUST, Math.round(Number(typed) || 0)));
    setTyped(String(n));
    if (n !== value) onChange(n);
  };
  return <input type="number" min={-MOST_ADJUST} max={MOST_ADJUST} aria-label={label} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />;
}
