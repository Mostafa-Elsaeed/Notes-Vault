import { useCallback, useEffect, useRef } from "react";
import { dragCard, type DragOptions, type Drop } from "@/lib/cardDrag";

interface Options extends DragOptions {
  /** What moves, when it is only a part of what was pressed. */
  card?: HTMLElement;
}

/** Moves cards onto places marked with data-drop: see dragCard. A card with data-kind only goes to places of the same kind. */
export function useCardDrag(drop: Drop) {
  const latest = useRef(drop);
  useEffect(() => {
    latest.current = drop;
  });
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  return useCallback((e: React.PointerEvent<HTMLElement>, id: string, { card = e.currentTarget, ...options }: Options = {}) => {
    // A second finger does not end what the first one moves.
    if (e.button !== 0 || !e.isPrimary) return;
    stop.current();
    stop.current = dragCard(e.nativeEvent, card, id, (...dropped) => latest.current(...dropped), options);
  }, []);
}
