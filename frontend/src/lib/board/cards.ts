import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { linkTo, plainText } from "./links";

/** The top left corner of a card */
export type Spot = { x: number; y: number };

const LOOK = { roughness: 0, strokeWidth: 1, strokeColor: "#1e1e1e", fillStyle: "solid", roundness: { type: 3 } } as const;
/** Excalidraw's plain font */
const FONT = 6;

export const CARD_WIDTH = 260;
export const CARD_HEIGHT = 90;
const TEXT_WIDTH = 640;

/** A card that leads to a file. @param name How a link to it is written */
export const fileCard = (title: string, name: string, isPdf: boolean, { x, y }: Spot): ExcalidrawElement[] =>
  convertToExcalidrawElements([
    { ...LOOK, type: "rectangle", x, y, width: CARD_WIDTH, height: CARD_HEIGHT, backgroundColor: isPdf ? "#ffec99" : "#a5d8ff", link: linkTo(name), label: { text: title, fontSize: 20, fontFamily: FONT } },
  ]);

/** A card with a longer text. */
export const textCard = (text: string, { x, y }: Spot): ExcalidrawElement[] =>
  convertToExcalidrawElements([
    { ...LOOK, type: "rectangle", x, y, width: TEXT_WIDTH, height: 100, backgroundColor: "#ffffff", label: { text: plainText(text), fontSize: 16, fontFamily: FONT, textAlign: "left", verticalAlign: "top" } },
  ]);
