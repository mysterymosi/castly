import { Text as RNText, type TextProps as RNTextProps } from "react-native"

import { cn } from "@/lib/cn"

/**
 * One family, Inter Tight. Hero, display and title are the display voice (names, screen titles):
 * SemiBold, tracked tight as large sans needs. The rest is weighted a step heavier than the
 * scale's defaults because light text read thin on device. `caption` is the slate label: small
 * caps metadata such as "ACTOR · LAGOS".
 */
const variants = {
  hero: "text-hero tracking-[-1.2px]",
  display: "text-display tracking-[-0.9px]",
  "display-sm": "text-display-sm tracking-[-0.7px]",
  title: "text-title tracking-[-0.3px]",
  "title-sm": "font-headingSemibold text-title-sm",
  body: "font-bodyMedium text-body",
  "body-strong": "font-bodySemibold text-body",
  "body-sm": "font-bodyMedium text-body-sm",
  label: "font-bodySemibold text-body-sm",
  footnote: "font-bodyMedium text-footnote",
  caption: "font-bodySemibold text-caption uppercase tracking-widest tabular-nums",
} as const

const displayVariants = new Set<TextVariant>(["hero", "display", "display-sm", "title"])

const tones = {
  default: "text-text",
  muted: "text-textMuted",
  accent: "text-accentText",
  interested: "text-interestedText",
  pass: "text-passText",
  positive: "text-positiveText",
  danger: "text-dangerText",
  onAccent: "text-onAccent",
  inverse: "text-inverse",
  onInverse: "text-onInverse",
  onPass: "text-onPass",
  onInterested: "text-onInterested",
  onPositive: "text-onPositive",
  onDanger: "text-onDanger",
} as const

export type TextVariant = keyof typeof variants
export type TextTone = keyof typeof tones

export type TextProps = RNTextProps & {
  variant?: TextVariant
  tone?: TextTone
  /** Display variants only: the italic cut, for the one emphasised word in a headline. */
  italic?: boolean
  className?: string
}

export function Text({ variant = "body", tone = "default", italic = false, className, ...rest }: TextProps) {
  const display = displayVariants.has(variant)
  const heading = display
  const large = display && variant !== "title"
  // One font class only: `cn` joins classes without resolving conflicts.
  const family = display ? (italic ? "font-displayItalic" : "font-display") : undefined
  return (
    <RNText
      accessibilityRole={heading ? "header" : rest.accessibilityRole}
      maxFontSizeMultiplier={large ? 1.5 : 2}
      className={cn(family, withOverrides(variants[variant], className), tones[tone], className)}
      {...rest}
    />
  )
}

/**
 * Drops a variant's text-transform or tracking class when the caller sets its own: `cn` only
 * joins classes, and with both present the stylesheet's order would pick the winner, not the
 * caller (`tracking-widest` beats `tracking-normal`).
 */
function withOverrides(variantClasses: string, className?: string) {
  if (!className) return variantClasses
  const own = className.split(/\s+/)
  const setsCase = own.some((c) => ["uppercase", "lowercase", "capitalize", "normal-case"].includes(c))
  const setsTracking = own.some((c) => c.startsWith("tracking-"))
  return variantClasses
    .split(" ")
    .filter((c) => !(setsCase && c === "uppercase") && !(setsTracking && c.startsWith("tracking-")))
    .join(" ")
}
