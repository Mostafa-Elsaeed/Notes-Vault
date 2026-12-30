import { expect, it } from "vitest";
import { isOneColour, pictureOf, withIcon } from "./ownIcons";

it("changes one icon, and gives the usual one back", () => {
  const icons = withIcon({ plus: "star" }, "tool:habits", "heart");
  expect(icons).toEqual({ plus: "star", "tool:habits": "heart" });
  expect(withIcon(icons, "plus", null)).toEqual({ "tool:habits": "heart" });
  expect(withIcon(icons, "plus", "zap").plus).toBe("zap");
});

it("takes only pictures that it made itself", () => {
  expect(pictureOf("data:image/png;base64,AA")).toEqual({ href: "data:image/png;base64,AA", isTinted: false });
  expect(pictureOf("tint:data:image/png;base64,AA")?.isTinted).toBe(true);
  expect(["heart", "https://example.com/a.png", "data:image/svg+xml,<svg/>", "tint:heart"].map(pictureOf)).toEqual([null, null, null, null]);
});

it("knows a picture of one colour, which can follow the theme", () => {
  const [black, almost, red, clear] = [[0, 0, 0, 255], [9, 9, 9, 200], [220, 20, 20, 255], [80, 200, 10, 0]];
  expect(isOneColour([black, almost, clear].flat())).toBe(true);
  expect(isOneColour([red, clear].flat())).toBe(true);
  expect(isOneColour([black, red, clear].flat())).toBe(false);
  // A photo without anything clear around it.
  expect(isOneColour([black, almost].flat())).toBe(false);
  expect(isOneColour(clear)).toBe(false);
});
