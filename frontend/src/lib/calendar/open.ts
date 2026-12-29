import { createStore } from "@/lib/store";

/** Whether the small calendar is open. */
export const calendarOpen = createStore(false);
export const toggleCalendar = () => calendarOpen.set(!calendarOpen.get());
export const closeCalendar = () => calendarOpen.set(false);
