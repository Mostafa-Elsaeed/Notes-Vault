/** The paragraphs of a selection. In a PDF every line ends with a break, also within a sentence and within a word. */
export function clean(text: string, lines: boolean) {
  const whole = lines ? text.replace(/(\p{L})[-\u2010\u00AD]\s*\n\s*(?=\p{Ll})/gu, "$1").replace(/\s*\n\s*/g, " ") : text;
  return whole
    .split("\n")
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
