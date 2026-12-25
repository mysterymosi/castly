import { fontSize } from "@workspace/ui-tokens"
import { forwardRef, useState } from "react"
import { TextInput, View, type TextInputProps } from "react-native"

import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { cn } from "@/lib/cn"

type TextFieldProps = TextInputProps & {
  label: string
  hint?: string
  error?: string | null
  className?: string
  inputClassName?: string
}

/**
 * Labelled input: white field on the page with a hairline border that turns ink on focus, a
 * visible label above, and the hint or error below.
 */
export const TextField = forwardRef<TextInput, TextFieldProps>(function TextField(
  { label, hint, error, className, inputClassName, onFocus, onBlur, multiline, style, ...rest },
  ref,
) {
  const { color } = useTokens()
  const [focused, setFocused] = useState(false)

  return (
    <View className={cn("gap-1.5", className)}>
      <Text variant="label">{label}</Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={color.textMuted}
        selectionColor={color.focus}
        cursorColor={color.text}
        multiline={multiline}
        onFocus={(event) => {
          setFocused(true)
          onFocus?.(event)
        }}
        onBlur={(event) => {
          setFocused(false)
          onBlur?.(event)
        }}
        className={cn(
          "min-h-[50px] rounded-[10px] bg-surface px-4 font-bodyMedium text-text outline-none",
          // `text-body` carries a line height, which on a one-line iOS input pushes the text down
          // and clips descenders. One-line fields set only the size (below) and centre themselves.
          multiline ? "min-h-28 py-3 text-body" : "py-0",
          error
            ? "border-[1.5px] border-dangerText"
            : focused
              ? "border-[1.5px] border-text"
              : "border border-border focus:border-[1.5px] focus:border-text",
          inputClassName,
        )}
        style={[
          multiline
            ? { textAlignVertical: "top" }
            : { fontSize: fontSize.body[0], textAlignVertical: "center" },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <Text variant="footnote" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="footnote" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  )
})
