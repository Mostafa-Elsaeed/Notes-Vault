"use client";

import { Moon, Sun } from "@/components/ui/appIcons";
import { useEffect } from "react";
import { updateSettings, useSettings } from "@/lib/settings";
import { applyTheme } from "@/lib/theme";
import { IconButton } from "./IconButton";

/** Dark or light, for the pages before signing in. It is the same setting as in the app. */
export function ThemeToggle() {
  const { theme } = useSettings();
  useEffect(() => applyTheme(theme), [theme]);
  const other = theme === "dark" ? "light" : "dark";
  return (
    <IconButton label={`Use the ${other} theme`} onClick={() => updateSettings({ theme: other })}>
      {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
    </IconButton>
  );
}
