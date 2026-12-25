"use client";

import { CalendarDays, ChevronLeft, ChevronRight, ImageIcon, LayoutGrid, MoreVertical, Plus, SquareKanban, Star, Table2, Trash2, ListPlus, SquareSplitHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { BY_CHANGE, BY_TITLE, byDay, canGroup, columnsOf, firstWeekday, isoDay, type Item, itemsOf, matches, monthDays, type Order, pictureOf, sorted } from "@/lib/supertags/items";
import { dayOf, newNoteText, onDay, textOf, type Value, valueOf } from "@/lib/supertags/properties";
import type { Field } from "@/lib/supertags/schema";
import { useSupertags } from "@/lib/supertags/store";
import { isImage, join, validateName } from "@/lib/vault/paths";
import { FieldInput, setField } from "./Fields";
import { useVaultSnapshot } from "./hooks";
import { useCardDrag } from "./useCardDrag";
import { useWorkspace } from "./WorkspaceContext";

type Kind = "table" | "board" | "calendar" | "gallery";
const KINDS: { id: Kind; name: string; icon: React.ReactNode }[] = [
  { id: "table", name: "Table", icon: <Table2 size={16} /> },
  { id: "board", name: "Board", icon: <SquareKanban size={16} /> },
  { id: "calendar", name: "Calendar", icon: <CalendarDays size={16} /> },
  { id: "gallery", name: "Gallery", icon: <LayoutGrid size={16} /> },
];

/** How a tag is looked at, on this device. */
interface Look {
  kind?: Kind;
  group?: string;
  date?: string;
  order?: Order;
}
const lookKey = (vaultId: string) => `notesvault.views.${vaultId}`;
function readLooks(vaultId: string): Record<string, Look> {
  try {
    return JSON.parse(localStorage.getItem(lookKey(vaultId)) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

const NEWEST: Order = { by: BY_CHANGE, down: true };

/** Drawing thousands of notes at once takes long. */
const AT_ONCE = 200;

interface ViewProps {
  items: Item[];
  fields: Field[];
  open: (item: Item, e: { ctrlKey: boolean; metaKey: boolean }) => void;
  change: (item: Item, field: Field, value: Value) => void;
  /** Makes a new note with these values. */
  add: (values: Record<string, Value>) => void;
  menu: (item: Item, e: React.MouseEvent, more?: { title: string; onClick: () => void }[]) => void;
}

/** All notes with a tag, together. */
export function TagView({ tag }: { tag: string }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const supertag = useSupertags(vault).find((s) => s.tag.toLowerCase() === tag.toLowerCase());
  const fields = useMemo(() => supertag?.fields ?? [], [supertag]);
  const [look, setLook] = useState<Look>(() => readLooks(vault.id)[tag.toLowerCase()] ?? {});
  const [filter, setFilter] = useState("");
  /** What was changed here and is not saved yet: a card must not jump back until it is. */
  const [pending, setPending] = useState<Record<string, Record<string, Value>>>({});

  const updateLook = (change: Look) => {
    const next = { ...look, ...change };
    setLook(next);
    localStorage.setItem(lookKey(vault.id), JSON.stringify({ ...readLooks(vault.id), [tag.toLowerCase()]: next }));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => itemsOf(vault, tag), [vault, tag, snapshot]);
  const groups = fields.filter(canGroup);
  const dates = fields.filter((f) => f.type === "date");
  const group = groups.find((f) => f.name === look.group) ?? groups.find((f) => f.type === "select") ?? groups[0];
  const date = dates.find((f) => f.name === look.date) ?? dates[0];
  const kind = look.kind ?? (group?.type === "select" ? "board" : "table");
  const order = look.order ?? NEWEST;

  const items = useMemo(() => {
    const now = all.map((item) => {
      const mine = pending[item.path];
      if (!mine) return item;
      const kept = Object.entries(item.properties).filter(([k]) => !Object.keys(mine).some((name) => name.toLowerCase() === k.toLowerCase()));
      return { ...item, properties: { ...Object.fromEntries(kept), ...mine } };
    });
    return sorted(filter.trim() ? now.filter((i) => matches(i, fields, filter.trim())) : now, order, fields);
  }, [all, pending, filter, order, fields]);

  const change: ViewProps["change"] = (item, field, value) => {
    setPending((p) => ({ ...p, [item.path]: { ...p[item.path], [field.name]: value } }));
    void setField(ws, item.path, field.name, value).then(() =>
      setPending((p) => {
        // Changed again in the meantime: that one is still on its way.
        if (!p[item.path] || p[item.path][field.name] !== value) return p;
        const rest = { ...p[item.path] };
        delete rest[field.name];
        const next = { ...p, [item.path]: rest };
        if (!Object.keys(rest).length) delete next[item.path];
        return next;
      }),
    );
  };

  const add: ViewProps["add"] = async (values) => {
    const name = (await ws.askText(`New #${tag}`, "", "The name of the note"))?.trim();
    if (!name) return;
    const problem = validateName(name);
    if (problem) return ws.notice(problem);
    try {
      const folder = supertag?.folder ?? "";
      const taken = vault.exists(join(folder, `${name}.md`));
      const { path } = await vault.create(vault.getAvailablePath(folder, name, "md"), newNoteText(tag, values));
      if (taken) ws.notice(`There was a note "${name}" already. The new one is "${path}".`);
    } catch (e) {
      ws.notice(`The note could not be made: ${(e as Error).message}`);
    }
  };

  const open: ViewProps["open"] = (item, e) => ws.openFile(item.path, { newLeaf: e.ctrlKey || e.metaKey });
  const menu: ViewProps["menu"] = (item, e, more = []) => {
    e.preventDefault();
    e.stopPropagation();
    ws.showMenu(e, [
      ...more,
      ...(more.length ? [{ separator: true }] : []),
      { title: "Open in new tab", icon: <SquareSplitHorizontal size={16} />, onClick: () => ws.openFile(item.path, { newLeaf: true }) },
      { title: "Delete note", icon: <Trash2 size={16} />, danger: true, onClick: () => void ws.deleteEntry(item.path) },
    ]);
  };

  const props: ViewProps = { items, fields, open, change, add, menu };
  const setUp = (
    <button className="mod-cta" onClick={() => ws.editSupertag(tag)}>
      Set up fields
    </button>
  );
  const empty = !all.length ? `No notes have #${tag} yet.` : !items.length ? "No note fits the filter." : null;

  return (
    <div className="tag-view">
      <div className="tag-view-bar" role="toolbar" aria-label="View">
        <div className="tag-view-kinds">
          {KINDS.map((k) => (
            <button key={k.id} aria-pressed={kind === k.id} className={kind === k.id ? "is-active" : ""} title={k.name} aria-label={k.name} onClick={() => updateLook({ kind: k.id })}>
              {k.icon}
              <span>{k.name}</span>
            </button>
          ))}
        </div>
        <input type="search" placeholder="Filter…" aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {kind === "board" && groups.length > 1 && <Pick label="Columns" value={group!.name} options={groups.map((f) => [f.name, f.name])} onChange={(name) => updateLook({ group: name })} />}
        {kind === "calendar" && dates.length > 1 && <Pick label="Date" value={date!.name} options={dates.map((f) => [f.name, f.name])} onChange={(name) => updateLook({ date: name })} />}
        {kind !== "calendar" && kind !== "table" && (
          <Pick
            label="Sort by"
            value={order.by}
            options={[[BY_CHANGE, "Last change"], [BY_TITLE, "Name"], ...fields.map((f): [string, string] => [f.name, f.name])]}
            onChange={(by) => updateLook({ order: { by, down: by === BY_CHANGE || fields.some((f) => f.name === by && f.type === "rating") } })}
          />
        )}
        <div className="tag-view-actions">
          <button className="clickable-icon" aria-label="Fields" title="Fields" onClick={() => ws.editSupertag(tag)}>
            <ListPlus size={18} />
          </button>
          <button className="mod-cta tag-view-new" onClick={() => void add({})}>
            <Plus size={16} /> New
          </button>
        </div>
      </div>
      {kind === "board" ? (
        group ? (
          <Board {...props} group={group} />
        ) : (
          <Hint text="A board needs a field of the kind Choice, like a status. Each choice becomes a column.">{setUp}</Hint>
        )
      ) : kind === "calendar" ? (
        date ? (
          <Calendar {...props} date={date} />
        ) : (
          <Hint text="A calendar needs a field of the kind Date.">{setUp}</Hint>
        )
      ) : empty ? (
        <Hint text={empty}>{!all.length && !supertag && setUp}</Hint>
      ) : kind === "gallery" ? (
        <Gallery {...props} />
      ) : (
        <Table {...props} order={order} setOrder={(o) => updateLook({ order: o })} />
      )}
    </div>
  );
}

function Pick({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <select className="dropdown tag-view-pick" aria-label={label} title={label} value={options.some(([v]) => v === value) ? value : options[0][0]} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, name]) => (
        <option key={v} value={v}>
          {label}: {name}
        </option>
      ))}
    </select>
  );
}

function Hint({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="tag-view-hint">
      <p>{text}</p>
      {children}
    </div>
  );
}

/** Shows the first notes, and the rest when asked. */
function useSome(items: Item[]) {
  const [all, setAll] = useState(false);
  const more = !all && items.length > AT_ONCE && (
    <button className="tag-view-more" onClick={() => setAll(true)}>
      Show all {items.length}
    </button>
  );
  return { some: all ? items : items.slice(0, AT_ONCE), more };
}

const showDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: y === new Date().getFullYear() ? undefined : "numeric" });
};

function Shown({ field, value }: { field: Field; value: Value }) {
  if (field.type === "rating" && typeof value === "number") {
    return (
      <span className="field-stars" aria-label={`${value} of 5`}>
        {Array.from({ length: Math.min(5, Math.max(0, Math.round(value))) }, (_, i) => (
          <Star key={i} size={12} className="is-on" />
        ))}
      </span>
    );
  }
  const day = field.type === "date" && dayOf(value);
  if (field.type === "checkbox") return <span className="field-chip">{value ? field.name : `Not ${field.name}`}</span>;
  return (
    <span className={field.type === "select" ? "field-chip" : ""} dir="auto" title={field.name}>
      {day ? showDay(day) : textOf(value).replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")}
    </span>
  );
}

function Card({ item, fields, open, menu, more, drag, children }: Pick<ViewProps, "fields" | "open" | "menu"> & {
  item: Item;
  more?: { title: string; onClick: () => void }[];
  drag?: (e: React.PointerEvent<HTMLElement>, id: string) => void;
  children?: React.ReactNode;
}) {
  const filled = fields.map((f) => [f, valueOf(f, item.properties)] as const).filter(([f, v]) => v !== null && f.type !== "image");
  return (
    <div
      className="tag-card"
      data-item={item.path}
      role="link"
      tabIndex={0}
      onClick={(e) => open(item, e)}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && open(item, e)}
      onPointerDown={drag && ((e) => drag(e, item.path))}
      onContextMenu={(e) => menu(item, e, more)}
    >
      {children}
      <div className="tag-card-title" dir="auto">
        <span>{item.title}</span>
        <button className="clickable-icon" aria-label={`Menu of ${item.title}`} onClick={(e) => menu(item, e, more)}>
          <MoreVertical size={16} />
        </button>
      </div>
      {filled.length > 0 && (
        <div className="tag-card-fields">
          {filled.map(([f, v]) => (
            <Shown key={f.name} field={f} value={v} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- table ----------

function Table({ items, fields, open, change, menu, order, setOrder }: ViewProps & { order: Order; setOrder: (order: Order) => void }) {
  const { some, more } = useSome(items);
  const head = (by: string, name: string) => {
    const on = order.by === by;
    return (
      <th key={by} aria-sort={on ? (order.down ? "descending" : "ascending") : undefined}>
        <button dir="auto" onClick={() => setOrder({ by, down: on && !order.down })}>
          {name} {on && (order.down ? "↓" : "↑")}
        </button>
      </th>
    );
  };
  return (
    <div className="tag-table-area">
      <table className="tag-table">
        <thead>
          <tr>
            {head(BY_TITLE, "Name")}
            {fields.map((f) => head(f.name, f.name))}
            <th />
          </tr>
        </thead>
        <tbody>
          {some.map((item) => (
            <tr key={item.path} onContextMenu={(e) => menu(item, e)}>
              <td>
                <button className="tag-table-title" dir="auto" onClick={(e) => open(item, e)}>
                  {item.title}
                </button>
              </td>
              {fields.map((f) => (
                <td key={f.name}>
                  <FieldInput field={f} label={`${f.name} of ${item.title}`} value={valueOf(f, item.properties)} onChange={(v) => change(item, f, v)} />
                </td>
              ))}
              <td>
                <button className="clickable-icon" aria-label={`Menu of ${item.title}`} onClick={(e) => menu(item, e)}>
                  <MoreVertical size={16} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {more}
    </div>
  );
}

// ---------- board ----------

function Board({ items, fields, group, open, change, add, menu }: ViewProps & { group: Field }) {
  const columns = columnsOf(items, group);
  const others = fields.filter((f) => f !== group);
  const move = (item: Item | undefined, column: (typeof columns)[number] | undefined) => {
    if (item && column && !column.items.includes(item)) change(item, group, column.value);
  };
  const drag = useCardDrag((id, target) => move(items.find((i) => i.path === id), columns[Number(target)]));
  return (
    <div className="tag-board" data-scroll="x">
      {columns.map((column, i) =>
        // The first one is only for what is left over.
        column.value === null && !column.items.length ? null : (
          <section key={`${typeof column.value} ${column.name}`} className="tag-column" data-drop={i} aria-label={column.name}>
            <header>
              <span dir="auto">{column.name}</span>
              <span className="tree-item-flair">{column.items.length}</span>
              <button className="clickable-icon" aria-label={`New note in ${column.name}`} title="New note" onClick={() => add(column.value === null ? {} : { [group.name]: column.value })}>
                <Plus size={16} />
              </button>
            </header>
            <div className="tag-column-cards" data-scroll="y">
              <ColumnCards
                items={column.items}
                card={(item) => (
                  <Card
                    key={item.path}
                    item={item}
                    fields={others}
                    open={open}
                    menu={menu}
                    drag={drag}
                    more={columns.filter((c) => c !== column && c.value !== null).map((c) => ({ title: `Move to ${c.name}`, onClick: () => move(item, c) }))}
                  />
                )}
              />
            </div>
          </section>
        ),
      )}
    </div>
  );
}

function ColumnCards({ items, card }: { items: Item[]; card: (item: Item) => React.ReactNode }) {
  const { some, more } = useSome(items);
  return (
    <>
      {some.map(card)}
      {more}
    </>
  );
}

// ---------- calendar ----------

function Calendar({ items, date, open, change, add, menu }: ViewProps & { date: Field }) {
  const [shown, setShown] = useState(() => new Date());
  const { days, undated } = byDay(items, date);
  const today = isoDay(new Date());
  const cells = monthDays(shown.getFullYear(), shown.getMonth(), firstWeekday(navigator.language));
  const turn = (by: number) => setShown((d) => new Date(d.getFullYear(), d.getMonth() + by, 1));
  const drag = useCardDrag((id, day) => {
    const item = items.find((i) => i.path === id);
    if (!item) return;
    const old = valueOf(date, item.properties);
    if ((dayOf(old) ?? "") !== day) change(item, date, onDay(old, day));
  });
  const chip = (item: Item) => (
    <div
      key={item.path}
      className="tag-event"
      data-item={item.path}
      role="link"
      tabIndex={0}
      dir="auto"
      title={item.title}
      onClick={(e) => open(item, e)}
      onKeyDown={(e) => e.key === "Enter" && open(item, e)}
      onPointerDown={(e) => drag(e, item.path)}
      onContextMenu={(e) => menu(item, e)}
    >
      {item.title}
    </div>
  );
  return (
    <div className="tag-calendar" data-scroll="y">
      <div className="tag-calendar-bar">
        <button className="clickable-icon" aria-label="Month before" onClick={() => turn(-1)}>
          <ChevronLeft size={18} />
        </button>
        <h2 aria-live="polite">{shown.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2>
        <button className="clickable-icon" aria-label="Next month" onClick={() => turn(1)}>
          <ChevronRight size={18} />
        </button>
        <button onClick={() => setShown(new Date())}>Today</button>
      </div>
      <div className="tag-days">
        {cells.slice(0, 7).map((d) => (
          <div key={d.getDay()} className="tag-weekday">
            {d.toLocaleDateString(undefined, { weekday: "short" })}
          </div>
        ))}
        {cells.map((d) => {
          const day = isoDay(d);
          return (
            <div key={day} data-drop={day} className={`tag-day${d.getMonth() !== shown.getMonth() ? " is-outside" : ""}${day === today ? " is-today" : ""}`}>
              <button className="tag-day-number" aria-label={`New note on ${d.toLocaleDateString()}`} title="New note on this day" onClick={() => add({ [date.name]: day })}>
                {d.getDate()}
              </button>
              {days.get(day)?.map(chip)}
            </div>
          );
        })}
      </div>
      <section className="tag-undated" data-drop="" aria-label={`Without ${date.name}`}>
        <h3 dir="auto">
          Without {date.name} <span className="tree-item-flair">{undated.length}</span>
        </h3>
        <div>
          <ColumnCards items={undated} card={chip} />
        </div>
      </section>
    </div>
  );
}

// ---------- gallery ----------

function Gallery({ items, fields, open, menu }: ViewProps) {
  const { vault } = useWorkspace();
  const { some, more } = useSome(items);
  return (
    <div className="tag-gallery">
      {some.map((item) => {
        const picture = pictureOf(item, fields, vault, isImage);
        return (
          <Card key={item.path} item={item} fields={fields} open={open} menu={menu}>
            <div className="tag-card-picture">
              {picture ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={picture} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} />
              ) : (
                <ImageIcon size={28} />
              )}
            </div>
          </Card>
        );
      })}
      {more}
    </div>
  );
}
