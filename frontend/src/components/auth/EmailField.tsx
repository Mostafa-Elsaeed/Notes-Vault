import { Mail } from "@/components/ui/appIcons";
import { TextField, type TextFieldProps } from "@/components/ui/TextField";

export const EmailField = ({ label = "Email", ...props }: Omit<TextFieldProps, "type" | "icon" | "label"> & { label?: string }) => (
  <TextField {...props} label={label} type="email" inputMode="email" autoComplete="email" required placeholder="you@example.com" icon={<Mail size={18} />} />
);
