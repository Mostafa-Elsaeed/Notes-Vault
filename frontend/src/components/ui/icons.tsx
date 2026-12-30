// The icons that a folder or a list can have, all from lucide-react. Only these are part of the app: all of them together
// would make it much larger. The names are saved in vaults, so none may be taken out.

import {
  Apple, Archive, Atom, Baby, Banknote, Beaker, Bell, Bike, Book, Bookmark, BookOpen, Bot, Box, Brain, Briefcase, Brush, Bug, Building, Bus, Cake, Calendar, Camera, Car, Cat,
  ChartLine, ChefHat, CircleCheck, Clapperboard, Clipboard, Clock, Cloud, Code, Coffee, Coins, Compass, Cpu, CreditCard, Database, Dog, Droplet, Dumbbell, Feather, FileText,
  Film, Flag, Flame, FlaskConical, Flower, Folder, FolderHeart, Gamepad2, Gem, Gift, Globe, GraduationCap, Guitar, Hammer, Handshake, Headphones, Heart, HeartPulse, House, Image,
  Inbox, Key, Lamp, Landmark, Languages, Laptop, Leaf, Library, Lightbulb, ListTodo, type LucideIcon, Mail, Map, MapPin, Megaphone, MessageCircle, Mic, Moon, Mountain, Music, Newspaper,
  NotebookPen, Package, Palette, PartyPopper, PawPrint, Pencil, Phone, PiggyBank, Pill, Pizza, Plane, Plug, Printer, Puzzle, Receipt, Rocket, Ruler, Scale, School, Scissors, Server,
  Settings, Shield, Ship, Shirt, ShoppingBag, ShoppingCart, Smartphone, Smile, Sofa, Sparkles, Sprout, Star, Stethoscope, Store, Sun, Target, Tent, Terminal, Ticket, Train,
  TreePine, Trophy, Truck, Tv, Umbrella, User, Users, Utensils, Video, Wallet, Watch, Wifi, Wine, Wrench, Zap,
} from "lucide-react";
import { createElement } from "react";

/** Each with other words that it is found by. */
const ALL: Record<string, [LucideIcon, string?]> = {
  house: [House, "home"], briefcase: [Briefcase, "work job"], "shopping-cart": [ShoppingCart, "buy groceries"], "book-open": [BookOpen, "read study"],
  "graduation-cap": [GraduationCap, "study university school"], heart: [Heart, "love health"], users: [Users, "family people team"], dumbbell: [Dumbbell, "sport gym fitness"],
  plane: [Plane, "travel trip flight"], car: [Car, "drive"], wallet: [Wallet, "money finance"], target: [Target, "goal"], lightbulb: [Lightbulb, "idea"], star: [Star, "favourite"],
  code: [Code, "programming developer"], rocket: [Rocket, "project launch startup"], music: [Music, "song"], palette: [Palette, "art design paint"], utensils: [Utensils, "food eat restaurant"],
  "paw-print": [PawPrint, "pet animal"], sprout: [Sprout, "plant garden"], wrench: [Wrench, "tool repair"], gift: [Gift, "present birthday"], calendar: [Calendar, "date"],
  folder: [Folder], "folder-heart": [FolderHeart, "favourite"], "file-text": [FileText, "note document"], "notebook-pen": [NotebookPen, "journal diary"], archive: [Archive, "old"], inbox: [Inbox],
  bookmark: [Bookmark], book: [Book], library: [Library, "books"], newspaper: [Newspaper, "news article"], clipboard: [Clipboard], "list-todo": [ListTodo, "tasks"],
  "circle-check": [CircleCheck, "done"], flag: [Flag], bell: [Bell, "reminder"], clock: [Clock, "time"], watch: [Watch, "time"], pencil: [Pencil, "write"], feather: [Feather, "write poem"],
  brush: [Brush, "paint"], image: [Image, "picture photo"], camera: [Camera, "photo"], film: [Film, "movie"], clapperboard: [Clapperboard, "movie"], video: [Video], tv: [Tv, "series"],
  headphones: [Headphones, "podcast"], mic: [Mic, "voice"], guitar: [Guitar], "gamepad-2": [Gamepad2, "game play"], puzzle: [Puzzle, "game"], ticket: [Ticket, "event"],
  "party-popper": [PartyPopper, "party"], cake: [Cake, "birthday"], trophy: [Trophy, "win"], user: [User, "person me"], baby: [Baby, "child"], smile: [Smile], handshake: [Handshake, "client deal"],
  "message-circle": [MessageCircle, "chat"], phone: [Phone, "call"], mail: [Mail, "letter"], megaphone: [Megaphone, "marketing"], languages: [Languages, "translate"], globe: [Globe, "world web"],
  map: [Map, "travel"], "map-pin": [MapPin, "place"], compass: [Compass], mountain: [Mountain, "hike"], tent: [Tent, "camp"], umbrella: [Umbrella, "beach insurance"], train: [Train], bus: [Bus],
  bike: [Bike], ship: [Ship], truck: [Truck, "delivery"], building: [Building, "office"], store: [Store, "shop"], school: [School], landmark: [Landmark, "bank museum history"], sofa: [Sofa, "furniture"],
  lamp: [Lamp], key: [Key, "password"], shield: [Shield, "security"], hammer: [Hammer, "build"], ruler: [Ruler, "measure"], scissors: [Scissors], shirt: [Shirt, "clothes"],
  "shopping-bag": [ShoppingBag, "buy"], package: [Package, "delivery"], box: [Box], gem: [Gem], banknote: [Banknote, "money"], coins: [Coins, "money"], "credit-card": [CreditCard, "pay"],
  "piggy-bank": [PiggyBank, "save money"], receipt: [Receipt, "bill"], scale: [Scale, "law"], "chart-line": [ChartLine, "report statistics"], "heart-pulse": [HeartPulse, "health"],
  stethoscope: [Stethoscope, "doctor"], pill: [Pill, "medicine"], brain: [Brain, "learn mind"], apple: [Apple, "fruit"], pizza: [Pizza, "food"], "chef-hat": [ChefHat, "recipe cook"],
  coffee: [Coffee], wine: [Wine, "drink"], dog: [Dog, "pet"], cat: [Cat, "pet"], leaf: [Leaf, "nature"], flower: [Flower, "garden"], "tree-pine": [TreePine, "nature forest"], sun: [Sun, "summer"],
  moon: [Moon, "night sleep"], cloud: [Cloud, "weather"], droplet: [Droplet, "water"], flame: [Flame, "fire"], zap: [Zap, "energy"], sparkles: [Sparkles, "new magic"], laptop: [Laptop, "computer"],
  smartphone: [Smartphone, "phone"], cpu: [Cpu, "hardware"], server: [Server], database: [Database, "data"], terminal: [Terminal, "command"], bug: [Bug], bot: [Bot, "ai robot"], wifi: [Wifi, "network"],
  plug: [Plug], printer: [Printer], settings: [Settings], "flask-conical": [FlaskConical, "science lab"], beaker: [Beaker, "chemistry"], atom: [Atom, "physics science"],
};

export const ICON_NAMES = Object.keys(ALL);
export function findIcons(words: string) {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  return ICON_NAMES.filter((name) => wanted.every((w) => name.includes(w) || ALL[name][1]?.includes(w)));
}

export const iconOf = (name: string): LucideIcon | undefined => (Object.hasOwn(ALL, name) ? ALL[name][0] : undefined);
/** Nothing for a name that this version does not know. */
export function NamedIcon({ name, size = 16 }: { name: string; size?: number }) {
  const Icon = iconOf(name);
  return Icon ? createElement(Icon, { size, "aria-hidden": true }) : null;
}
export const isIcon = (name: string | undefined): name is string => name !== undefined && Object.hasOwn(ALL, name);
