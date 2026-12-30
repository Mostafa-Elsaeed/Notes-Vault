// Where prayers can be for: a country and one of its cities, and what is usual there.

import { PLACE_LIST } from "./placeList";
import type { MethodId, Rules } from "./times";

export interface City extends Pick<Rules, "lat" | "lng" | "zone"> {
  name: string;
}
export interface Country {
  /** "EG" */
  code: string;
  name: string;
  /** The one of its time zone first. */
  cities: City[];
}

const USUAL: Partial<Record<MethodId, string>> = {
  egypt: "EG SD LY SY LB PS",
  makkah: "SA YE BH",
  karachi: "PK IN BD AF NP",
  dubai: "AE OM",
  qatar: "QA",
  kuwait: "KW",
  jordan: "JO",
  turkey: "TR",
  tehran: "IR",
  morocco: "MA EH",
  algeria: "DZ",
  tunisia: "TN",
  singapore: "MY SG ID BN",
  russia: "RU",
  france: "FR",
  america: "US CA",
};
const HANAFI = "PK IN BD AF NP UZ TM TJ KG KZ";

export const usualFor = (country: string): Pick<Rules, "method" | "hanafi"> => ({
  method: (Object.entries(USUAL).find(([, codes]) => codes.split(" ").includes(country))?.[0] as MethodId | undefined) ?? "mwl",
  hanafi: HANAFI.split(" ").includes(country),
});

export function readCountries(): Country[] {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  return PLACE_LIST.trim()
    .split("\n")
    .map((line) => {
      const [code, ...cities] = line.split("|");
      return {
        code,
        name: names.of(code) ?? code,
        cities: cities.map((city) => {
          const [name, lat, lng, zone] = city.split(";");
          return { name, lat: Number(lat), lng: Number(lng), zone };
        }),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A guess from the clock of the device. */
export function placeOfZone(countries: Country[], zone: string): { country: Country; city: City } {
  // Some browsers still say "Asia/Calcutta" for "Asia/Kolkata".
  const sameName = (name: string) => new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  for (const isIt of [(c: City) => c.zone === zone, (c: City) => sameName(c.zone) === sameName(zone)])
    for (const country of countries) {
      const city = country.cities.find(isIt);
      if (city) return { country, city };
    }
  const country = countries.find((c) => c.code === "SA")!;
  return { country, city: country.cities.find((c) => c.name === "Mecca")! };
}
