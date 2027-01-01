import type { ReactNode } from "react";
import { type OwnSwitch, turnOwn, useFeature } from "@/lib/features";
import { Setting, Toggle } from "./ui";

interface OwnSettingProps {
  id: OwnSwitch;
  description: string;
  /** What the switch is called, when that is not the name of the feature. */
  name?: string;
}

/** The switch for what each user can turn on and off for themselves. */
export function OwnSetting({ id, description, name = `Enable ${id}` }: OwnSettingProps) {
  const on = useFeature(id);
  return (
    <Setting name={name} description={`${description} Only for you, on all your devices.`}>
      <Toggle label={name} value={on} onChange={(value) => turnOwn(id, value)} />
    </Setting>
  );
}

/** A page of the settings about one of them. The rest of it is only there while it is on. */
export function OwnFeature({ id, title, description, name, children }: OwnSettingProps & { title: string; children: ReactNode }) {
  const on = useFeature(id);
  return (
    <>
      <h2>{title}</h2>
      <OwnSetting id={id} name={name} description={description} />
      {on && children}
    </>
  );
}
