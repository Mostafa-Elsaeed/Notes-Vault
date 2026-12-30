"use client";

// Icons to choose from, with a field to find them. It is a part of the page where it is needed, and no window.

import { Search } from "@/components/ui/appIcons";
import { type ComponentType, type ReactNode, useState } from "react";
import { findIcons, NamedIcon } from "./icons";

interface IconPickerProps {
  icon: string | undefined;
  onIcon: (icon: string) => void;
  /** Other choices, before the icons. */
  children?: ReactNode;
  autoFocus?: boolean;
  /** Which there are, and how one is drawn. Usually those of folders and lists. */
  from?: { find: (words: string) => string[]; Icon: ComponentType<{ name: string }> };
}

const OF_FOLDERS = { find: findIcons, Icon: NamedIcon };

export function IconPicker({ icon, onIcon, children, autoFocus, from: { find, Icon } = OF_FOLDERS }: IconPickerProps) {
  const [words, setWords] = useState("");
  const found = find(words);
  return (
    <div className="icon-picker" role="group" aria-label="Icons">
      <label>
        <Search size={14} />
        <input
          type="search"
          aria-label="Find an icon"
          placeholder="Find an icon"
          autoComplete="off"
          autoFocus={autoFocus}
          value={words}
          onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // In a form, this would save it.
            e.preventDefault();
            if (words && found.length) onIcon(found[0]);
          }}
        />
      </label>
      <div className="icon-picker-all">
        {!words && children}
        {found.map((name) => (
          <button key={name} type="button" aria-pressed={name === icon} aria-label={name.replace(/-/g, " ")} title={name.replace(/-/g, " ")} onClick={() => onIcon(name)}>
            <Icon name={name} />
          </button>
        ))}
      </div>
      {!found.length && <p>No icon for this. Try another English word.</p>}
    </div>
  );
}
