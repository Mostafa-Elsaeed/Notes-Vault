import type { ReactNode } from "react";
import { useKeyHint } from "./useShortcuts";

interface EmptyActionProps {
  icon: ReactNode;
  name: string;
  /** Whose keys are shown behind it. */
  command?: string;
  /** Of no use without a keyboard. */
  isForKeys?: boolean;
  onClick: () => void;
}

/** One line of what can be done in an empty tab. */
export function EmptyAction({ icon, name, command, isForKeys, onClick }: EmptyActionProps) {
  const { label } = useKeyHint();
  const keys = command && label(command);
  return (
    <button className={`empty-state-action${isForKeys ? " mod-keyboard" : ""}`} onClick={onClick}>
      {icon}
      <span>{name}</span>
      {keys && <kbd className="suggestion-hotkey">{keys}</kbd>}
    </button>
  );
}
