"use client";

// Settings → Icons: all icons of the app, each of which can be changed. Only the logo stays.

import { type AppIcon, ChosenIcon, findAppIcons, ICON_GROUPS, ImageDown, RotateCcw, Search, X } from "@/components/ui/appIcons";
import { IconPicker } from "@/components/ui/IconPicker";
import { type OwnIcons, pictureOf, readPicture, saveOwnIcons, useOwnIcons, withIcon } from "@/lib/ownIcons";
import { type KeyboardEvent, useRef, useState } from "react";
import { useWorkspace } from "./WorkspaceContext";

const FROM = { find: findAppIcons, Icon: ChosenIcon };

export function IconSettings() {
  const { askConfirm, notice } = useWorkspace();
  const own = useOwnIcons();
  const [words, setWords] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const changed = ICON_GROUPS.flatMap((g) => g.icons).filter(({ id }) => Object.hasOwn(own, id)).length;
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = ICON_GROUPS.map(({ title, icons }) => ({
    title,
    icons: icons.filter(({ id, label }) => wanted.every((w) => `${label} ${title} ${id}`.toLowerCase().includes(w))),
  })).filter((g) => g.icons.length);

  const save = (icons: OwnIcons) => {
    try {
      saveOwnIcons(icons);
    } catch (error) {
      notice((error as Error).message);
    }
  };
  /** Only the icons to choose from are closed, and not the settings. */
  const closeWithEscape = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.querySelector<HTMLElement>("[aria-expanded=true]")?.focus();
    setOpen(null);
  };
  const reset = async () => {
    if (await askConfirm("Reset all icons", `Give ${changed === 1 ? "the icon that you changed" : `all ${changed} icons that you changed`} the usual look again?`, "Reset")) save({});
  };

  return (
    <div className="icon-settings">
      <h2>Icons</h2>
      <p className="setting-item-description">Choose an icon to change it, everywhere it is used. Tools at the sides have their own. Icons of folders and lists are chosen where they are. Each device keeps its own icons.</p>
      <div className="icon-settings-bar">
        <label className="tasks-filter">
          <Search size={16} />
          <input type="search" aria-label="Find what to change" placeholder="Find, such as habits or delete" value={words} onChange={(e) => setWords(e.target.value)} />
        </label>
        <button className="mod-icon-text" disabled={!changed} onClick={() => void reset()}>
          <RotateCcw size={16} /> Reset all{changed > 0 && ` (${changed})`}
        </button>
      </div>
      {groups.map(({ title, icons }) => (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          <div className="icon-tiles" onKeyDown={closeWithEscape}>
            {icons.map((icon) => (
              <Tile
                key={icon.id}
                icon={icon}
                value={Object.hasOwn(own, icon.id) ? own[icon.id] : undefined}
                isOpen={open === icon.id}
                onOpen={() => setOpen((o) => (o === icon.id ? null : icon.id))}
                onChange={(value) => save(withIcon(own, icon.id, value))}
              />
            ))}
          </div>
        </section>
      ))}
      {!groups.length && <p className="setting-item-description">Nothing is called that.</p>}
    </div>
  );
}

interface TileProps {
  icon: AppIcon;
  /** What was chosen instead of the usual one. */
  value: string | undefined;
  isOpen: boolean;
  onOpen: () => void;
  onChange: (value: string | null) => void;
}

function Tile({ icon: { id, label, Icon }, value, isOpen, onOpen, onChange }: TileProps) {
  const { notice } = useWorkspace();
  const file = useRef<HTMLInputElement>(null);
  const tile = useRef<HTMLButtonElement>(null);
  const close = () => {
    onOpen();
    tile.current?.focus();
  };
  const read = async (picture: File | undefined) => {
    if (!picture) return;
    try {
      onChange(await readPicture(picture));
    } catch (error) {
      notice((error as Error).message);
    }
  };
  return (
    <>
      <button ref={tile} className={`icon-tile${value ? " is-changed" : ""}`} aria-expanded={isOpen} title={value ? `${label} (changed)` : label} onClick={onOpen}>
        <Icon size={20} />
        <span>{label}</span>
      </button>
      {isOpen && (
        <div className="folder-icon-picker">
          <IconPicker icon={value && !pictureOf(value) ? value : id} onIcon={onChange} from={FROM} autoFocus={matchMedia("(hover: hover)").matches} />
          <footer>
            <button type="button" className="mod-icon-text" title="An SVG, PNG, JPEG or WebP file" onClick={() => file.current?.click()}>
              <ImageDown size={16} /> Own picture…
            </button>
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              aria-label={`Picture for ${label}`}
              onChange={(e) => {
                void read(e.target.files?.[0]);
                // The same file can be chosen again.
                e.target.value = "";
              }}
            />
            {value && (
              <button type="button" className="mod-icon-text" onClick={() => (onChange(null), tile.current?.focus())}>
                <RotateCcw size={16} /> Usual icon
              </button>
            )}
            <button type="button" className="clickable-icon" aria-label="Close the icons" title="Close (Escape)" onClick={close}>
              <X size={16} />
            </button>
          </footer>
        </div>
      )}
    </>
  );
}
