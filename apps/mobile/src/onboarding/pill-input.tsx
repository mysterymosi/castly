import { fontFamily, fontSize } from "@workspace/ui-tokens"
import { TextInput, View, type TextInputProps } from "react-native"

import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"

type PillInputProps = Omit<TextInputProps, "style" | "className" | "accessibilityLabel"> & {
  /** Read out in place of a visible label: the step's title is the visible one. */
  label: string
  hint?: string
  error?: string | null
}

/** The sheet's one field: a soft full-width pill, with a hint or a problem under it. */
export function PillInput({ label, hint, error, ...rest }: PillInputProps) {
  const { color } = useTokens()
  return (
    <View className="w-full gap-2">
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={color.textMuted}
        selectionColor={color.focus}
        cursorColor={color.text}
        // No line height: on a one-line iOS input it pushes the text down and clips descenders.
        style={{
          height: 54,
          borderRadius: 27,
          paddingHorizontal: 20,
          paddingVertical: 0,
          borderWidth: 1.5,
          borderColor: error ? color.dangerText : "transparent",
          backgroundColor: color.surfaceMuted,
          color: color.text,
          fontFamily: fontFamily.bodyMedium,
          fontSize: fontSize.body[0] + 1,
          textAlignVertical: "center",
        }}
        {...rest}
      />
      {error || hint ? (
        <Text
          variant="footnote"
          tone={error ? "danger" : "muted"}
          className="text-center"
          accessibilityLiveRegion="polite"
        >
          {error ?? hint}
        </Text>
      ) : null}
    </View>
  )
}
