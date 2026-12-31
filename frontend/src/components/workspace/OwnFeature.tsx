import type { ReactNode } from "react";
import { type OwnSwitch, turnOwn, useFeature } from "@/lib/features";
import { Setting, Toggle } from "./ui";

interface OwnSettingProps {
  id: OwnSwitch;
  description: string;
}

/** The switch for what each user can turn on and off for themselves. */
export function OwnSetting({ id, description }: OwnSettingProps) {
  const on = useFeature(id);
  return (
    <Setting name={`Enable ${id}`} description={`${description} Only for you, on all your devices.`}>
      <Toggle label={`Enable ${id}`} value={on} onChange={(value) => turnOwn(id, value)} />
    </Setting>
  );
}

/** A page of the settings about one of them. The rest of it is only there while it is on. */
export function OwnFeature({ id, title, description, children }: OwnSettingProps & { title: string; children: ReactNode }) {
  const on = useFeature(id);
  return (
    <>
      <h2>{title}</h2>
      <OwnSetting id={id} description={description} />
      {on && children}
    </>
  );
}
