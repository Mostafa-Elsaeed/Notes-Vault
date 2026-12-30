import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Icons can be changed by the user, which only those of the app itself know about.
    files: ["src/**"],
    ignores: ["src/components/ui/appIcons.tsx", "src/components/ui/icons.tsx"],
    rules: { "no-restricted-imports": ["error", { paths: [{ name: "lucide-react", message: "Take icons from @/components/ui/appIcons." }] }] },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "public/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
