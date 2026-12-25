/**
 * Castly brand palette ("Seen properly"): a screening room. Projector and Celluloid carry the
 * interface, Safelight is the one light in the room: brand marks, progress, selection and what is
 * new. Never a button; those are ink. Positive and danger are functional signals only, never
 * decoration.
 */
export const palette = {
  /** Projector: text on light, the dark ground. */
  projector: "#0D0D0F",
  projectorSurface: "#17171A",
  projectorSurfaceMuted: "#222226",
  projectorBorder: "#2E2E34",
  projectorBorderStrong: "#6E6E77",
  /** Celluloid: the light ground. */
  celluloid: "#F2F1EE",
  paper: "#FFFFFF",
  celluloidMuted: "#E8E6E1",
  /** Matte: hairlines and quiet fills on light. */
  matte: "#D9D6CF",
  matteStrong: "#827E76",
  /** Graphite: secondary text on light. */
  graphite: "#5E5E66",
  /** Ash: secondary text on dark. */
  ash: "#9A9AA2",
  /** Celluloid, dimmed: body copy on dark, a step brighter than Ash. */
  celluloidSoft: "#C9C8C4",
  /** Celluloid, barely dimmed: the line under a name on a photo. */
  celluloidDim: "#E4E3DF",
  /** Safelight: the brand accent, never a button. Ink text on it; on light grounds only at 24 px+ or as a mark. */
  safelight: "#E2492F",
  safelightLift: "#F0634A",
  /** Accent text and focus on light grounds. */
  safelightDeep: "#B8321C",
  positive: "#1A6B5B",
  positiveLift: "#4CC3A8",
  danger: "#B8321C",
  dangerLift: "#FF7A63",
} as const

export type ColorScheme = "light" | "dark"

export type ColorRole =
  | "bg"
  | "surface"
  | "surfaceMuted"
  | "border"
  | "borderStrong"
  | "text"
  | "textMuted"
  | "accent"
  | "accentPressed"
  | "onAccent"
  | "accentText"
  | "interested"
  | "onInterested"
  | "interestedText"
  | "pass"
  | "onPass"
  | "passText"
  | "positive"
  | "onPositive"
  | "positiveText"
  | "danger"
  | "onDanger"
  | "dangerText"
  | "focus"
  | "inverse"
  | "onInverse"

/**
 * `interested` marks the deck's positive decision (its stamp, not its button) and shares Safelight with `accent`. `pass` is its
 * neutral counterpart: an outline in the text colour, never red. Status and errors use
 * `positive` and `danger`, so a decision never reads as success or failure.
 */
export const colors: Record<ColorScheme, Record<ColorRole, string>> = {
  light: {
    bg: palette.celluloid,
    // White surfaces stand off the Celluloid page; hairlines do the rest.
    surface: palette.paper,
    surfaceMuted: palette.celluloidMuted,
    border: palette.matte,
    borderStrong: palette.matteStrong,
    text: palette.projector,
    textMuted: palette.graphite,
    accent: palette.safelight,
    // Lighter, not darker, when pressed: ink text must keep 4.5:1.
    accentPressed: palette.safelightLift,
    onAccent: palette.projector,
    accentText: palette.safelightDeep,
    interested: palette.safelight,
    onInterested: palette.projector,
    interestedText: palette.safelightDeep,
    pass: palette.projector,
    onPass: palette.celluloid,
    passText: palette.projector,
    positive: palette.positive,
    onPositive: palette.paper,
    positiveText: palette.positive,
    danger: palette.danger,
    onDanger: palette.paper,
    dangerText: palette.danger,
    focus: palette.safelightDeep,
    inverse: palette.projector,
    onInverse: palette.celluloid,
  },
  dark: {
    bg: palette.projector,
    surface: palette.projectorSurface,
    surfaceMuted: palette.projectorSurfaceMuted,
    border: palette.projectorBorder,
    borderStrong: palette.projectorBorderStrong,
    text: palette.celluloid,
    textMuted: palette.ash,
    accent: palette.safelight,
    accentPressed: palette.safelightLift,
    onAccent: palette.projector,
    accentText: palette.safelightLift,
    interested: palette.safelight,
    onInterested: palette.projector,
    interestedText: palette.safelightLift,
    pass: palette.celluloid,
    onPass: palette.projector,
    passText: palette.celluloid,
    positive: palette.positiveLift,
    onPositive: palette.projector,
    positiveText: palette.positiveLift,
    danger: palette.dangerLift,
    onDanger: palette.projector,
    dangerText: palette.dangerLift,
    focus: palette.celluloid,
    inverse: palette.celluloid,
    onInverse: palette.projector,
  },
}

/** Text/background pairs the UI is allowed to use. `large` pairs only need 3:1 (text >= 18.66px bold or 24px, and non-text UI). */
export const contrastPairs: ReadonlyArray<{
  fg: ColorRole
  bg: ColorRole
  large?: boolean
}> = [
  { fg: "text", bg: "bg" },
  { fg: "text", bg: "surface" },
  { fg: "text", bg: "surfaceMuted" },
  { fg: "textMuted", bg: "bg" },
  { fg: "textMuted", bg: "surface" },
  { fg: "textMuted", bg: "surfaceMuted" },
  { fg: "onAccent", bg: "accent" },
  { fg: "onAccent", bg: "accentPressed" },
  { fg: "onInterested", bg: "interested" },
  { fg: "onPass", bg: "pass" },
  { fg: "onInverse", bg: "inverse" },
  { fg: "accentText", bg: "bg" },
  { fg: "accentText", bg: "surface" },
  { fg: "interestedText", bg: "bg" },
  { fg: "interestedText", bg: "surface" },
  { fg: "passText", bg: "bg" },
  { fg: "passText", bg: "surface" },
  { fg: "onPositive", bg: "positive" },
  { fg: "onDanger", bg: "danger" },
  { fg: "positiveText", bg: "bg" },
  { fg: "positiveText", bg: "surface" },
  { fg: "positiveText", bg: "surfaceMuted" },
  { fg: "dangerText", bg: "bg" },
  { fg: "dangerText", bg: "surface" },
  { fg: "dangerText", bg: "surfaceMuted" },
  { fg: "accentText", bg: "surfaceMuted" },
  // Safelight itself on the ground: marks and 24 px+ type only.
  { fg: "accent", bg: "bg", large: true },
  { fg: "accent", bg: "surface", large: true },
  { fg: "borderStrong", bg: "bg", large: true },
  { fg: "borderStrong", bg: "surface", large: true },
  { fg: "focus", bg: "bg", large: true },
  { fg: "focus", bg: "surface", large: true },
]

function channel(value: number) {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrastRatio(a: string, b: string) {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** "#RRGGBB" -> "R G B", for `rgb(var(--x) / <alpha-value>)` CSS variables. */
export function hexToRgbChannels(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ")
}

/**
 * The web theme as shadcn's CSS variables, from the same roles as native. `primary` is the ink
 * pill; Safelight is not a button colour. `--radius` is tighter than
 * shadcn's default for the editorial look.
 */
export function webThemeVars(scheme: ColorScheme): Record<string, string> {
  const c = colors[scheme]
  return {
    "--background": c.bg,
    "--foreground": c.text,
    "--card": c.surface,
    "--card-foreground": c.text,
    "--popover": c.surface,
    "--popover-foreground": c.text,
    "--primary": c.inverse,
    "--primary-foreground": c.onInverse,
    "--secondary": c.surfaceMuted,
    "--secondary-foreground": c.text,
    "--muted": c.surfaceMuted,
    "--muted-foreground": c.textMuted,
    "--accent": c.surfaceMuted,
    "--accent-foreground": c.text,
    "--destructive": c.dangerText,
    "--border": c.border,
    "--input": c.borderStrong,
    "--ring": c.focus,
    "--action-text": c.accentText,
    "--positive": c.positiveText,
    "--radius": "0.375rem",
  }
}

/** `webThemeVars` for both schemes as one stylesheet, scoped to `html.<scope>` (light) and `html.<scope>.dark`. */
export function webThemeCss(scope = "castly") {
  const block = (scheme: ColorScheme) =>
    Object.entries(webThemeVars(scheme)).map(([name, value]) => `${name}:${value}`).join(";")
  // `html.<scope>` outranks shadcn's `:root` and `.dark` whatever the stylesheet order.
  return `html.${scope}{${block("light")}}html.${scope}.dark{${block("dark")}}`
}

/**
 * Font family names as registered with expo-font (one family per weight on native).
 * One family, Inter Tight: SemiBold, tracked tight, for names and headlines (`display`), the rest
 * for the interface. It covers Yoruba, Igbo and Hausa letters (ẹ ọ ṣ ǹ, combining tone marks and
 * dot below) and ₦. Instrument Serif and JetBrains Mono lack them; Cormorant Garamond was tried
 * and dropped for the cleaner single family.
 */
export const fontFamily = {
  display: "InterTight_600SemiBold",
  displayItalic: "InterTight_600SemiBold_Italic",
  heading: "InterTight_700Bold",
  headingSemibold: "InterTight_600SemiBold",
  body: "InterTight_400Regular",
  /** A title within body copy, such as a film's on a credit line. */
  bodyItalic: "InterTight_400Regular_Italic",
  bodyMedium: "InterTight_500Medium",
  bodySemibold: "InterTight_600SemiBold",
  bodyBold: "InterTight_700Bold",
} as const

/**
 * [fontSize, lineHeight] in px. Display line heights stay at Inter Tight's natural 1.21 or more:
 * on iOS a shorter line clips the stacked tone marks of names like "Ọ̀ṣẹ̀".
 */
export const fontSize = {
  caption: [12, 16],
  footnote: [13, 18],
  "body-sm": [15, 22],
  body: [16, 24],
  "title-sm": [18, 24],
  title: [22, 28],
  "display-sm": [28, 34],
  display: [36, 44],
  hero: [48, 58],
} as const satisfies Record<string, readonly [number, number]>

/** Slate-label tracking (caption), in px. */
export const letterSpacing = {
  slate: 1.5,
  tight: -0.5,
} as const

/** 4pt grid, in px. */
export const spacing = {
  0: 0,
  0.5: 2,
  1: 4,
  1.5: 6,
  2: 8,
  2.5: 10,
  3: 12,
  3.5: 14,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  9: 36,
  10: 40,
  11: 44,
  12: 48,
  14: 56,
  16: 64,
  20: 80,
  24: 96,
  28: 112,
  32: 128,
  36: 144,
} as const

/** Pills for actions and chips, `md` for fields, small radii elsewhere; photographs stay square. */
export const radius = {
  none: 0,
  sm: 6,
  md: 10,
  lg: 12,
  xl: 16,
  pill: 999,
} as const

/** Hairlines carry structure; shadows only lift what floats (sheets, the deck's top card). */
export const shadow = {
  card: "0px 1px 2px rgba(13, 13, 15, 0.06)",
  raised: "0px 8px 24px rgba(13, 13, 15, 0.18)",
} as const

export const motion = {
  fast: 120,
  base: 220,
  slow: 320,
  pressScale: 0.97,
} as const

export const size = {
  minTouch: 44,
  icon: 24,
  iconSm: 18,
} as const

export const tokens = {
  palette,
  colors,
  fontFamily,
  fontSize,
  letterSpacing,
  spacing,
  radius,
  shadow,
  motion,
  size,
} as const
