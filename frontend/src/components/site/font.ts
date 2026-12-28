import localFont from "next/font/local";

/** For headings. Part of the app, as it has to look right without internet, too. Licence: src/fonts/OFL.txt */
export const displayFont = localFont({ src: "../../fonts/WixMadeforDisplay.woff2", weight: "600 700", variable: "--font-display", display: "swap" });
