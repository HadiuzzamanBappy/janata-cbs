/**
 * The accent colour presets. The user's choice is kept in the
 * `clientConfig.storage.cookies.themeAccent` cookie, whose value is a preset `id`.
 */

interface ThemePreset {
  id: string;
  name: string;
  description: string;
  previewColor: string;
}

export const CBS_THEME_PRESETS = [
  {
    id: "color",
    name: "Janata Brand (Cyan)",
    description: "Core enterprise financial cyan",
    previewColor: "#00adee",
  },
  {
    id: "bw",
    name: "Monochrome (B&W)",
    description: "High contrast financial terminal",
    previewColor: "#18181b",
  },
] as const satisfies readonly ThemePreset[];

/** A preset `id`: `"color"` or `"bw"`. */
export type CbsThemeAccent = (typeof CBS_THEME_PRESETS)[number]["id"];

export const DEFAULT_THEME_ACCENT: CbsThemeAccent = "color";

export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year
