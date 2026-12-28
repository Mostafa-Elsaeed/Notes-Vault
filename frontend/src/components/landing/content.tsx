import {
  Bot, BookOpen, CalendarDays, FileLock2, FileText, GitBranch, Globe, Highlighter, KanbanSquare, LayoutPanelLeft, Link2, MessagesSquare, Mic, PenLine, Puzzle, ServerCog, Share2, Tags,
} from "lucide-react";
import type { ReactNode } from "react";

// The words and pictures of the landing page. Every picture is the real app.

interface Example {
  id: string;
  label: string;
  icon: ReactNode;
  title: string;
  text: string;
  picture: string;
  alt: string;
  /** The part to keep in view on a phone, where the picture is cut off at the sides */
  focus: string;
}

export const EXAMPLES: Example[] = [
  {
    id: "reading",
    label: "Reading list",
    icon: <BookOpen size={16} />,
    title: "A shelf for the books you read",
    text: "Tag a note with #book and it gets fields for the author, the rating and the status. The notes of the tag then open as a gallery with covers.",
    picture: "tags-gallery",
    alt: "A gallery of book covers with author, status and rating",
    focus: "62% 0",
  },
  {
    id: "projects",
    label: "Project board",
    icon: <KanbanSquare size={16} />,
    title: "A board for everything in progress",
    text: "Drag a card to the next column and the status changes in the note itself. Every card is a full note with text, tasks and links.",
    picture: "tags-board",
    alt: "A board with projects in columns by status",
    focus: "45% 0",
  },
  {
    id: "calendar",
    label: "Calendar",
    icon: <CalendarDays size={16} />,
    title: "Deadlines on a calendar",
    text: "The same notes by date. Drag one to another day to move its deadline.",
    picture: "tags-calendar",
    alt: "A month calendar with notes on their due dates",
    focus: "70% 0",
  },
  {
    id: "research",
    label: "Research",
    icon: <Highlighter size={16} />,
    title: "Quotes that lead back to the page",
    text: "Read a PDF or a saved web page next to your note. Select a passage to quote it, and the quote keeps a link to the exact place.",
    picture: "cite",
    alt: "A PDF with a highlighted passage beside a note that quotes it",
    focus: "82% 0",
  },
  {
    id: "handwriting",
    label: "Handwriting",
    icon: <PenLine size={16} />,
    title: "Lecture notes and sketches with a pen",
    text: "Draw on endless whiteboards or write straight on a PDF. With a stylus, the palm of your hand is ignored.",
    picture: "whiteboard",
    alt: "A whiteboard with handwriting and shapes",
    focus: "50% 0",
  },
  {
    id: "ask",
    label: "Ask your notes",
    icon: <MessagesSquare size={16} />,
    title: "Answers from what you wrote",
    text: "Connect Claude or a model that runs at home, and ask about your vault. The AI suggests changes; you decide which to keep.",
    picture: "chat",
    alt: "The AI chat beside a note",
    focus: "100% 0",
  },
];

export const FEATURES: { title: string; items: { icon: ReactNode; name: string; text: string }[] }[] = [
  {
    title: "Write and connect",
    items: [
      { icon: <FileText size={20} />, name: "Plain Markdown", text: "Formatting appears while you type. Export a vault as files at any time." },
      { icon: <Link2 size={20} />, name: "Links and backlinks", text: "Every note shows which others mention it, linked or not." },
      { icon: <Tags size={20} />, name: "Supertags", text: "Give a tag its own fields, and see its notes as a table, board, calendar or gallery." },
      { icon: <LayoutPanelLeft size={20} />, name: "Tiles", text: "Many notes on the screen at once, arranged from the keyboard." },
    ],
  },
  {
    title: "Bring things in",
    items: [
      { icon: <Globe size={20} />, name: "Web clipper", text: "Keep a page as clean text, or exactly as it looks." },
      { icon: <Mic size={20} />, name: "Voice notes", text: "Speak, and your own server turns it into text." },
      { icon: <Bot size={20} />, name: "AI, if you want it", text: "Claude, OpenAI, or a local model. Off until you add one." },
      { icon: <Puzzle size={20} />, name: "Obsidian plugins", text: "Many community plugins run here, too." },
    ],
  },
  {
    title: "Keep and share",
    items: [
      { icon: <FileLock2 size={20} />, name: "Locked folders", text: "Encrypted in the browser. The server cannot read them." },
      { icon: <Share2 size={20} />, name: "Public pages", text: "Share a note or a folder with a link, a password and an end date." },
      { icon: <GitBranch size={20} />, name: "GitHub sync", text: "Your vault in a repository, in both directions." },
      { icon: <ServerCog size={20} />, name: "Linked servers", text: "Two Quanta servers keep each other up to date, or one is the backup." },
    ],
  },
];

export const KEYS: { keys: string[]; does: string }[] = [
  { keys: ["Alt", "O"], does: "Jump to any note" },
  { keys: ["Alt", "P"], does: "Run any command" },
  { keys: ["Alt", "N"], does: "Write a new note" },
  { keys: ["Alt", "Enter"], does: "Open a tile beside this one" },
];

export const COMPOSE = `services:
  notes-vault:
    image: ghcr.io/cloudcodes-uk/quanta-vault:latest
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - ./notes-data:/data`;
