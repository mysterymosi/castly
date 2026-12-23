import { Image } from "expo-image"
import { View } from "react-native"

import { Icon } from "@/components/ui/icon"
import { PressableScale } from "@/components/ui/pressable-scale"

const SIZE = 64

/**
 * The booker's profile photo as a 64px circle that opens the photo picker. Empty it's a grey circle
 * with a camera and a plus badge; with a photo it shows it with a small camera badge.
 */
export function ProfilePhotoButton({
  imageUrl,
  disabled = false,
  onPress,
}: {
  imageUrl?: string | null
  /** While a change saves. */
  disabled?: boolean
  onPress: () => void
}) {
  return (
    // Fixed-size box: PressableScale fills its parent, which in a row would push out the name.
    <View style={{ width: SIZE, height: SIZE }}>
      <PressableScale
        haptic="tap"
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={imageUrl ? "Change profile photo" : "Add profile photo"}
        accessibilityState={{ disabled }}
        disabled={disabled}
        style={{ width: SIZE, height: SIZE }}
      >
        <View className="rounded-pill bg-surfaceMuted items-center justify-center overflow-hidden" style={{ width: SIZE, height: SIZE }}>
          {imageUrl ? (
            <Image
              source={{ uri: imageUrl }}
              recyclingKey={imageUrl}
              contentFit="cover"
              transition={150}
              style={{ width: SIZE, height: SIZE }}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <Icon name="camera" size={26} tone="textMuted" />
          )}
        </View>
        <View
          className="rounded-pill border-bg bg-inverse absolute items-center justify-center border-2"
          style={{ width: 24, height: 24, right: -2, bottom: -2 }}
        >
          <Icon name={imageUrl ? "camera" : "plus"} size={12} tone="onInverse" />
        </View>
      </PressableScale>
    </View>
  )
}
