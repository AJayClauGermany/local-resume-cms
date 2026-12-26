import { presetAttributify } from "@unocss/preset-attributify";
import { presetWind3 } from "@unocss/preset-wind3";
import type { UserConfig } from "@unocss/core";

/** Utilities work both as classes (`.text-sm`) and as attributes (`text="sm"`) */
export default {
  presets: [presetWind3(), presetAttributify()],
  theme: {
    colors: {
      // Set by each resume
      accent: "var(--accent)",
    },
  },
} as UserConfig;
