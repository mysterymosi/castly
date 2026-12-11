import {
  InterTight_400Regular,
  InterTight_400Regular_Italic,
  InterTight_500Medium,
  InterTight_600SemiBold,
  InterTight_600SemiBold_Italic,
  InterTight_700Bold,
} from "@expo-google-fonts/inter-tight"
import { fontFamily } from "@workspace/ui-tokens"

/**
 * Keys must match `fontFamily` in @workspace/ui-tokens.
 * Inter Tight includes ẹ ọ ṣ ǹ, combining tone marks, the combining dot below and ₦, so Yoruba,
 * Igbo and Hausa names never fall back glyph by glyph.
 * Roles that share a face (`display`/`headingSemibold`/`bodySemibold`, `heading`/`bodyBold`) are
 * registered once per family name.
 */
const fontSources = [
  [fontFamily.display, InterTight_600SemiBold],
  [fontFamily.displayItalic, InterTight_600SemiBold_Italic],
  [fontFamily.heading, InterTight_700Bold],
  [fontFamily.headingSemibold, InterTight_600SemiBold],
  [fontFamily.body, InterTight_400Regular],
  [fontFamily.bodyItalic, InterTight_400Regular_Italic],
  [fontFamily.bodyMedium, InterTight_500Medium],
  [fontFamily.bodySemibold, InterTight_600SemiBold],
  [fontFamily.bodyBold, InterTight_700Bold],
] as const

export const appFonts = Object.fromEntries(fontSources)
