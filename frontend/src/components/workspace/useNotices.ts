import { useCallback, useState } from "react";
import type { NoticeAction, NoticeItem } from "./ui";

/** Short messages that go away by themselves. */
export function useNotices() {
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const dismiss = useCallback((id: number) => setNotices((n) => n.filter((x) => x.id !== id)), []);
  const notice = useCallback(
    (message: string, action?: NoticeAction) => {
      const id = Date.now() + Math.random();
      setNotices((n) => [...n, { id, message, action }]);
      setTimeout(() => dismiss(id), action ? 10_000 : 5000);
    },
    [dismiss],
  );
  return { notices, notice, dismiss };
}
