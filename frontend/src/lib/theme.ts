export type Theme = "dark" | "light";

/** All colours are variables that hang on these classes. */
export function applyTheme(theme: Theme) {
  document.body.classList.toggle("theme-dark", theme === "dark");
  document.body.classList.toggle("theme-light", theme === "light");
}
