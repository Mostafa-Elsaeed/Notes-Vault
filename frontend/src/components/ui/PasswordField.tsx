"use client";

import { Eye, EyeOff, Lock } from "@/components/ui/appIcons";
import { useState } from "react";
import { IconButton } from "./IconButton";
import { TextField, type TextFieldProps } from "./TextField";

/** A password, with a button that shows what was typed. */
export function PasswordField({ label = "Password", ...props }: Omit<TextFieldProps, "type" | "end" | "icon" | "label"> & { label?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      {...props}
      label={label}
      type={shown ? "text" : "password"}
      icon={<Lock size={18} />}
      spellCheck={false}
      autoCapitalize="none"
      end={
        <IconButton label={shown ? "Hide what is typed" : "Show what is typed"} aria-pressed={shown} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </IconButton>
      }
    />
  );
}
