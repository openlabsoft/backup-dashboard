import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import ts from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist/**", "data/**", ".node*/**"]),
  js.configs.recommended,
  ...ts.configs.recommended,
  hooks.configs.flat.recommended,
  { rules: { "no-undef": "off", "no-control-regex": "off", "preserve-caught-error": "off" } }, // TypeScript knows the names; the checks of typed text look for control characters on purpose, and the messages are written for people
]);
