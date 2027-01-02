"use client";

// All icons of the app itself. Everyone can choose others for them: see lib/ownIcons.ts. So no other file imports from lucide-react,
// apart from icons.tsx, with those that a folder or a list can have. The ids are saved in the settings, so they stay as they are.

import * as Lucide from "lucide-react";
import { createElement, useId } from "react";
import { pictureOf, useOwnIcon } from "@/lib/ownIcons";
import { findIcons, iconOf } from "./icons";

type Icon = Lucide.LucideIcon;
export interface AppIcon {
  id: string;
  /** What it is for. */
  label: string;
  Icon: React.ComponentType<Lucide.LucideProps>;
}
export const ICON_GROUPS: { title: string; icons: AppIcon[] }[] = [];

/** More to choose from than the icons of folders and those of the app. */
const MORE: Record<string, Icon> = {
  activity: Lucide.Activity, anchor: Lucide.Anchor, aperture: Lucide.Aperture, award: Lucide.Award, bird: Lucide.Bird, blocks: Lucide.Blocks, bolt: Lucide.Bolt, bomb: Lucide.Bomb, bone: Lucide.Bone,
  "brain-circuit": Lucide.BrainCircuit, candy: Lucide.Candy, castle: Lucide.Castle, "check-check": Lucide.CheckCheck, cherry: Lucide.Cherry, circle: Lucide.Circle, "circle-x": Lucide.CircleX, clover: Lucide.Clover,
  cog: Lucide.Cog, command: Lucide.Command, cookie: Lucide.Cookie, crown: Lucide.Crown, diamond: Lucide.Diamond, dna: Lucide.Dna, equal: Lucide.Equal, fan: Lucide.Fan, fingerprint: Lucide.Fingerprint, fish: Lucide.Fish,
  gauge: Lucide.Gauge, ghost: Lucide.Ghost, glasses: Lucide.Glasses, grape: Lucide.Grape, hexagon: Lucide.Hexagon, hourglass: Lucide.Hourglass, infinity: Lucide.Infinity, "layout-grid": Lucide.LayoutGrid, "life-buoy": Lucide.LifeBuoy,
  "list-checks": Lucide.ListChecks, "list-tree": Lucide.ListTree, magnet: Lucide.Magnet, medal: Lucide.Medal, menu: Lucide.Menu, "message-square": Lucide.MessageSquare, milestone: Lucide.Milestone, network: Lucide.Network, notebook: Lucide.Notebook,
  octagon: Lucide.Octagon, orbit: Lucide.Orbit, origami: Lucide.Origami, paintbrush: Lucide.Paintbrush, "pen-nib": Lucide.PenTool, pin: Lucide.Pin, plus: Lucide.Plus, power: Lucide.Power, radar: Lucide.Radar, rainbow: Lucide.Rainbow,
  recycle: Lucide.Recycle, satellite: Lucide.Satellite, send: Lucide.Send, "shield-check": Lucide.ShieldCheck, shell: Lucide.Shell, skull: Lucide.Skull, snail: Lucide.Snail, snowflake: Lucide.Snowflake, spade: Lucide.Spade, swords: Lucide.Swords,
  tags: Lucide.Tags, telescope: Lucide.Telescope, triangle: Lucide.Triangle, turtle: Lucide.Turtle, "user-round": Lucide.UserRound, volume: Lucide.Volume2, "wand-sparkles": Lucide.WandSparkles, waves: Lucide.Waves, waypoints: Lucide.Waypoints,
  webhook: Lucide.Webhook, wind: Lucide.Wind,
};
/** The usual icons of the app, which can also be chosen for something else. */
const USUAL = new Map<string, { Usual: Icon; label: string }>();

const drawn = (name: string): Icon | undefined => iconOf(name) ?? USUAL.get(name)?.Usual ?? (Object.hasOwn(MORE, name) ? MORE[name] : undefined);

/** By their names, by what the app uses them for, and by the other words of the icons of folders. */
export function findAppIcons(words: string): string[] {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const others = [...[...USUAL].map(([name, { label }]) => [name, label.toLowerCase()]), ...Object.keys(MORE).map((name) => [name, ""])];
  return [...new Set([...findIcons(words), ...others.filter((texts) => wanted.every((w) => texts.some((t) => t.includes(w)))).map(([name]) => name)])];
}
export function ChosenIcon({ name, size = 16 }: { name: string; size?: number }) {
  const Chosen = drawn(name);
  return Chosen ? createElement(Chosen, { size, "aria-hidden": true }) : null;
}

/** An SVG like the other icons, so that it has their place and their size everywhere. */
function Picture({ href, isTinted, size = 24, ...props }: Lucide.LucideProps & { href: string; isTinted: boolean }) {
  const id = useId();
  const { className, style, role } = props;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={style} role={role} aria-label={props["aria-label"]} aria-hidden={props["aria-hidden"] ?? (role ? undefined : true)}>
      {isTinted ? (
        <>
          <mask id={id} style={{ maskType: "alpha" }}>
            <image href={href} width={24} height={24} />
          </mask>
          <rect width={24} height={24} fill="currentColor" stroke="none" mask={`url(#${id})`} />
        </>
      ) : (
        <image href={href} width={24} height={24} />
      )}
    </svg>
  );
}

function own(id: string, Usual: Icon) {
  return function OwnIcon(props: Lucide.LucideProps) {
    const value = useOwnIcon(id);
    const picture = value ? pictureOf(value) : null;
    if (picture) return <Picture {...props} {...picture} />;
    // Another version may have had an icon that is not there now.
    return createElement((value && drawn(value)) || Usual, props);
  };
}
function group(title: string) {
  const icons: AppIcon[] = [];
  ICON_GROUPS.push({ title, icons });
  return (id: string, Usual: Icon, label: string) => {
    const Icon = own(id, Usual);
    icons.push({ id, label, Icon });
    if (!id.includes(":")) USUAL.set(id, { Usual, label });
    return Icon;
  };
}

const tool = group("Tools at the sides");
/** The tools and panels at the sides. Each has its own, so that habits can look different from a streak. */
export const TOOL_ICONS = {
  switcher: tool("tool:switcher", Lucide.ChevronsUpDown, "Quick switcher"),
  note: tool("tool:note", Lucide.FilePlus, "New note"),
  board: tool("tool:board", Lucide.PenTool, "Whiteboard"),
  calendar: tool("tool:calendar", Lucide.CalendarDays, "Calendar"),
  tasks: tool("tool:tasks", Lucide.ListTodo, "Tasks"),
  habits: tool("tool:habits", Lucide.Flame, "Habits"),
  missed: tool("tool:missed", Lucide.Bell, "Missed"),
  templates: tool("tool:templates", Lucide.LayoutTemplate, "Templates"),
  voice: tool("tool:voice", Lucide.Mic, "Voice note"),
  commands: tool("tool:commands", Lucide.Terminal, "Commands"),
  clip: tool("tool:clip", Lucide.Globe, "Web clipper"),
  github: tool("tool:github", Lucide.GitBranch, "GitHub sync"),
  peers: tool("tool:peers", Lucide.RefreshCw, "Server sync"),
  suggestions: tool("tool:suggestions", Lucide.Bot, "AI suggestions"),
  files: tool("tool:files", Lucide.Files, "Files"),
  search: tool("tool:search", Lucide.Search, "Search"),
  tags: tool("tool:tags", Lucide.Tags, "Tags"),
  backlinks: tool("tool:backlinks", Lucide.Link2, "Backlinks"),
  outgoing: tool("tool:outgoing", Lucide.Waypoints, "Outgoing links"),
  outline: tool("tool:outline", Lucide.ListTree, "Outline"),
  chat: tool("tool:chat", Lucide.MessageSquare, "AI chat"),
} as const;

const actions = group("Actions");
export const Plus = actions("plus", Lucide.Plus, "Add");
export const CirclePlus = actions("circle-plus", Lucide.CirclePlus, "New task");
export const Check = actions("check", Lucide.Check, "Done or chosen");
export const X = actions("x", Lucide.X, "Close");
export const Pencil = actions("pencil", Lucide.Pencil, "Change");
export const PencilLine = actions("pencil-line", Lucide.PencilLine, "Edit mode");
export const Trash2 = actions("trash-2", Lucide.Trash2, "Delete");
export const Copy = actions("copy", Lucide.Copy, "Copy");
export const Undo2 = actions("undo-2", Lucide.Undo2, "Undo");
export const Redo2 = actions("redo-2", Lucide.Redo2, "Redo");
export const RotateCcw = actions("rotate-ccw", Lucide.RotateCcw, "Again or reset");
export const RefreshCw = actions("refresh-cw", Lucide.RefreshCw, "Refresh");
export const Download = actions("download", Lucide.Download, "Download");
export const Upload = actions("upload", Lucide.Upload, "Upload");
export const Search = actions("search", Lucide.Search, "Search");
export const MoreHorizontal = actions("more-horizontal", Lucide.MoreHorizontal, "More, in a row");
export const MoreVertical = actions("more-vertical", Lucide.MoreVertical, "More, in a column");
export const Minus = actions("minus", Lucide.Minus, "Less");
export const Play = actions("play", Lucide.Play, "Start");
export const Pause = actions("pause", Lucide.Pause, "Pause");
export const Square = actions("square", Lucide.Square, "Stop, or an open task");
export const SkipForward = actions("skip-forward", Lucide.SkipForward, "Skip");
export const ExternalLink = actions("external-link", Lucide.ExternalLink, "Open elsewhere");
export const SquarePen = actions("square-pen", Lucide.SquarePen, "New chat");
export const UserPlus = actions("user-plus", Lucide.UserPlus, "Add a user");
export const Archive = actions("archive", Lucide.Archive, "Archive");
export const CornerDownLeft = actions("corner-down-left", Lucide.CornerDownLeft, "Enter");
export const Star = actions("star", Lucide.Star, "Favourite");
export const GripVertical = actions("grip-vertical", Lucide.GripVertical, "Handle to drag");

const view = group("View and movement");
export const ArrowLeft = view("arrow-left", Lucide.ArrowLeft, "Back");
export const ArrowRight = view("arrow-right", Lucide.ArrowRight, "Forward");
export const ArrowUp = view("arrow-up", Lucide.ArrowUp, "Up");
export const ArrowDown = view("arrow-down", Lucide.ArrowDown, "Down");
export const ArrowUpRight = view("arrow-up-right", Lucide.ArrowUpRight, "Sends");
export const ArrowDownLeft = view("arrow-down-left", Lucide.ArrowDownLeft, "Receives");
export const ArrowLeftRight = view("arrow-left-right", Lucide.ArrowLeftRight, "Swap");
export const ChevronLeft = view("chevron-left", Lucide.ChevronLeft, "Before");
export const ChevronRight = view("chevron-right", Lucide.ChevronRight, "Next, or closed");
export const ChevronDown = view("chevron-down", Lucide.ChevronDown, "Open");
export const ChevronsDownUp = view("chevrons-down-up", Lucide.ChevronsDownUp, "Close all folders");
export const ChevronsUpDown = view("chevrons-up-down", Lucide.ChevronsUpDown, "Switch vault");
export const PanelLeft = view("panel-left", Lucide.PanelLeft, "Left sidebar");
export const PanelRight = view("panel-right", Lucide.PanelRight, "Right sidebar");
export const Columns2 = view("columns-2", Lucide.Columns2, "Beside each other");
export const SquareSplitHorizontal = view("square-split-horizontal", Lucide.SquareSplitHorizontal, "Open beside");
export const Maximize = view("maximize", Lucide.Maximize, "Fill the screen");
export const Minimize = view("minimize", Lucide.Minimize, "Leave the full screen");
export const Maximize2 = view("maximize-2", Lucide.Maximize2, "Make larger");
export const Minimize2 = view("minimize-2", Lucide.Minimize2, "Make smaller");
export const ZoomIn = view("zoom-in", Lucide.ZoomIn, "Zoom in");
export const ZoomOut = view("zoom-out", Lucide.ZoomOut, "Zoom out");
export const Eye = view("eye", Lucide.Eye, "Show");
export const EyeOff = view("eye-off", Lucide.EyeOff, "Hide");
export const SortAsc = view("sort-asc", Lucide.SortAsc, "Order");
export const SlidersHorizontal = view("sliders-horizontal", Lucide.SlidersHorizontal, "Arrange");
export const Sun = view("sun", Lucide.Sun, "Light theme");
export const Moon = view("moon", Lucide.Moon, "Dark theme");
export const Settings = view("settings", Lucide.Settings, "Settings");
export const HelpCircle = view("help-circle", Lucide.HelpCircle, "Help");
export const LayoutDashboard = view("layout-dashboard", Lucide.LayoutDashboard, "Overview");
export const MapPin = view("map-pin", Lucide.MapPin, "My location");
export const Calculator = view("calculator", Lucide.Calculator, "Result of a sum");
export const Terminal = view("terminal", Lucide.Terminal, "Commands");

const notes = group("Notes and files");
export const FileText = notes("file-text", Lucide.FileText, "Note");
export const FilePlus = notes("file-plus", Lucide.FilePlus, "New note");
export const FilePlus2 = notes("file-plus-2", Lucide.FilePlus2, "New file on another server");
export const FileDown = notes("file-down", Lucide.FileDown, "Drop a file");
export const Files = notes("files", Lucide.Files, "All files");
export const Folder = notes("folder", Lucide.Folder, "Folder");
export const FolderOpen = notes("folder-open", Lucide.FolderOpen, "Open folder");
export const FolderPlus = notes("folder-plus", Lucide.FolderPlus, "New folder");
export const FolderInput = notes("folder-input", Lucide.FolderInput, "Move to a folder");
export const FolderCog = notes("folder-cog", Lucide.FolderCog, "Manage vaults");
export const FolderGit2 = notes("folder-git-2", Lucide.FolderGit2, "Repository");
export const LayoutTemplate = notes("layout-template", Lucide.LayoutTemplate, "Template");
export const NotebookPen = notes("notebook-pen", Lucide.NotebookPen, "Notes about a page");
export const BookOpen = notes("book-open", Lucide.BookOpen, "Reading view");
export const Code = notes("code", Lucide.Code, "Source");
export const Table2 = notes("table-2", Lucide.Table2, "Table");
export const Type = notes("type", Lucide.Type, "Title");
export const Quote = notes("quote", Lucide.Quote, "Quote");
export const Link2 = notes("link-2", Lucide.Link2, "Link");
export const Unlink = notes("unlink", Lucide.Unlink, "Unlink");
export const History = notes("history", Lucide.History, "Versions");
export const Paperclip = notes("paperclip", Lucide.Paperclip, "Attachment");
export const ImageDown = notes("image-down", Lucide.ImageDown, "Picture of a board");
export const Globe = notes("globe", Lucide.Globe, "Public or web");
export const Hash = notes("hash", Lucide.Hash, "Tag of a task");
export const Tag = notes("tag", Lucide.Tag, "Tag");
export const CookingPot = notes("cooking-pot", Lucide.CookingPot, "Recipe template");
export const GraduationCap = notes("graduation-cap", Lucide.GraduationCap, "Study template");
export const Plane = notes("plane", Lucide.Plane, "Travel template");
export const Target = notes("target", Lucide.Target, "Project template");
export const Users = notes("users", Lucide.Users, "People");

const tasks = group("Tasks, habits and calendar");
export const ListTodo = tasks("list-todo", Lucide.ListTodo, "Tasks");
export const List = tasks("list", Lucide.List, "List of tasks");
export const Inbox = tasks("inbox", Lucide.Inbox, "Inbox");
export const CalendarDays = tasks("calendar-days", Lucide.CalendarDays, "Day");
export const CalendarSync = tasks("calendar-sync", Lucide.CalendarSync, "From a connected account");
export const CalendarRange = tasks("calendar-range", Lucide.CalendarRange, "Week");
export const CalendarPlus = tasks("calendar-plus", Lucide.CalendarPlus, "New daily note");
export const Clock = tasks("clock", Lucide.Clock, "Time");
export const Bell = tasks("bell", Lucide.Bell, "Reminder");
export const BellRing = tasks("bell-ring", Lucide.BellRing, "Sound on");
export const BellOff = tasks("bell-off", Lucide.BellOff, "Sound off");
export const Repeat = tasks("repeat", Lucide.Repeat, "Repeat");
export const Flag = tasks("flag", Lucide.Flag, "Priority");
export const CircleDashed = tasks("circle-dashed", Lucide.CircleDashed, "To do");
export const CircleDot = tasks("circle-dot", Lucide.CircleDot, "Doing");
export const CircleCheck = tasks("circle-check", Lucide.CircleCheck, "Done");
export const SquareCheck = tasks("square-check", Lucide.SquareCheck, "Done task in the calendar");
export const Rows3 = tasks("rows-3", Lucide.Rows3, "Shown as a list");
export const SquareKanban = tasks("square-kanban", Lucide.SquareKanban, "Shown as a board");
export const Grid2x2 = tasks("grid-2x-2", Lucide.Grid2x2, "Shown as a matrix");
export const Columns3 = tasks("columns-3", Lucide.Columns3, "Columns");
export const PartyPopper = tasks("party-popper", Lucide.PartyPopper, "Nothing left to do");
export const Flame = tasks("flame", Lucide.Flame, "Streak");
export const Sunrise = tasks("sunrise", Lucide.Sunrise, "Morning");
export const Timer = tasks("timer", Lucide.Timer, "Focus timer");
export const Coffee = tasks("coffee", Lucide.Coffee, "Break");

const drawing = group("Drawing and voice");
export const PenLine = drawing("pen-line", Lucide.PenLine, "Pen");
export const PenTool = drawing("pen-tool", Lucide.PenTool, "Whiteboard");
export const Highlighter = drawing("highlighter", Lucide.Highlighter, "Highlighter");
export const Eraser = drawing("eraser", Lucide.Eraser, "Eraser");
export const Lasso = drawing("lasso", Lucide.Lasso, "Lasso");
export const Shapes = drawing("shapes", Lucide.Shapes, "Shapes");
export const Hand = drawing("hand", Lucide.Hand, "Move with a finger");
export const Mic = drawing("mic", Lucide.Mic, "Record");
export const AudioLines = drawing("audio-lines", Lucide.AudioLines, "Recording");

const status = group("Status and connections");
export const Info = status("info", Lucide.Info, "Information");
export const CircleAlert = status("circle-alert", Lucide.CircleAlert, "Problem");
export const TriangleAlert = status("triangle-alert", Lucide.TriangleAlert, "Warning");
export const LoaderCircle = status("loader-circle", Lucide.LoaderCircle, "Loading");
export const Lock = status("lock", Lucide.Lock, "Locked");
export const LockOpen = status("lock-open", Lucide.LockOpen, "Unlocked");
export const KeyRound = status("key-round", Lucide.KeyRound, "Key or password");
export const Mail = status("mail", Lucide.Mail, "Email address");
export const LogOut = status("log-out", Lucide.LogOut, "Sign out");
export const ShieldCheck = status("shield-check", Lucide.ShieldCheck, "Admin");
export const ShieldOff = status("shield-off", Lucide.ShieldOff, "No admin");
export const Ban = status("ban", Lucide.Ban, "Blocked");
export const Server = status("server", Lucide.Server, "Server");
export const GitBranch = status("git-branch", Lucide.GitBranch, "GitHub");
export const Sparkles = status("sparkles", Lucide.Sparkles, "AI");
export const Bot = status("bot", Lucide.Bot, "AI app");
export const Puzzle = status("puzzle", Lucide.Puzzle, "Plugin");
export const Keyboard = status("keyboard", Lucide.Keyboard, "Keyboard");

const section = group("Pages of the settings");
/** The pages of the settings. */
export const SECTION_ICONS = {
  editor: section("settings:editor", Lucide.PenLine, "Editor"),
  appearance: section("settings:appearance", Lucide.Palette, "Appearance"),
  icons: section("settings:icons", Lucide.Shapes, "Icons"),
  shortcuts: section("settings:shortcuts", Lucide.Keyboard, "Keyboard shortcuts"),
  symbols: section("settings:symbols", Lucide.Asterisk, "Symbols"),
  tools: section("settings:tools", Lucide.SlidersHorizontal, "Tools and panels"),
  files: section("settings:files", Lucide.EyeOff, "Hidden folders"),
  tasks: section("settings:tasks", Lucide.ListTodo, "Tasks"),
  habits: section("settings:habits", Lucide.Flame, "Habits"),
  calendars: section("settings:calendars", Lucide.CalendarSync, "Calendars"),
  reminders: section("settings:reminders", Lucide.Bell, "Reminders"),
  vaults: section("settings:vaults", Lucide.FolderOpen, "Vaults"),
  github: section("settings:github", Lucide.GitBranch, "GitHub sync"),
  shares: section("settings:shares", Lucide.Globe, "Shared notes"),
  ai: section("settings:ai", Lucide.Sparkles, "AI"),
  plugins: section("settings:plugins", Lucide.Puzzle, "Community plugins"),
  account: section("settings:account", Lucide.UserRound, "Account"),
  "admin-overview": section("settings:admin-overview", Lucide.LayoutDashboard, "Overview"),
  "admin-users": section("settings:admin-users", Lucide.Users, "Users"),
  "admin-settings": section("settings:admin-settings", Lucide.ServerCog, "Server settings"),
  "admin-ai": section("settings:admin-ai", Lucide.Sparkles, "AI for everyone"),
  "admin-voice": section("settings:admin-voice", Lucide.Mic, "Voice notes"),
  "admin-calendars": section("settings:admin-calendars", Lucide.CalendarSync, "Google and Outlook"),
  "admin-servers": section("settings:admin-servers", Lucide.Network, "Linked servers"),
} as const;
