import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // What runs in the browser takes its words from i18n/words.ts, which fetches
  // one language's; these files have every language's.
  {
    files: ["src/components/**", "src/hooks/**", "src/data/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", {
        paths: ["@/i18n/messages", "@/i18n/messages.en", "@/i18n/messages.ja", "@/i18n/word-files", "@/i18n/word-contents", "@/i18n/case-captions"].map((name) => ({
          name, allowTypeImports: true, message: "It has every language's words: use useT(), or i18n/words.ts.",
        })),
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "ios/**",
    "android/**",
  ]),
]);

export default eslintConfig;
