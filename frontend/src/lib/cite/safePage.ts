/**
 * Makes an HTML file safe to show in a frame that this app can look into, which is needed to see what is selected there.
 * The frame allows no scripts. This takes them out as well, and lets nothing load from elsewhere.
 */
export function safePage(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of doc.querySelectorAll("script, iframe, frame, object, embed, base, link, meta[http-equiv]")) el.remove();
  for (const el of doc.querySelectorAll("*")) {
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name)) el.removeAttribute(name);
      // Browsers ignore spaces and control characters in front of and within "javascript:".
      else if (/^(?:href|xlink:href|action|formaction|src)$/i.test(name) && /^(?:javascript|vbscript):/i.test(value.replace(/[\u0000-\u0020]/g, ""))) el.removeAttribute(name);
    }
  }
  for (const link of doc.querySelectorAll("a, area")) {
    if (link.getAttribute("href")?.startsWith("#")) {
      link.removeAttribute("target");
    } else {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
  }
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "default-src 'none'; img-src data: blob:; font-src data:; media-src data:; style-src 'unsafe-inline'; form-action 'none'";
  // Links within the page would otherwise lead to this app.
  const base = doc.createElement("base");
  base.href = "about:srcdoc";
  doc.head.prepend(policy, base);
  const style = doc.createElement("style");
  style.textContent = `mark.nv-quote{background:rgba(255,208,0,.42)!important;color:inherit!important;cursor:pointer}mark.nv-quote.is-shown{background:rgba(255,150,0,.75)!important}`;
  doc.head.append(style);
  return `${doc.compatMode === "CSS1Compat" ? "<!DOCTYPE html>" : ""}${doc.documentElement.outerHTML}`;
}

/** The text of an HTML file, in the encoding that it names. */
export function decodePage(bytes: Uint8Array) {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const name = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(start)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(name).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
