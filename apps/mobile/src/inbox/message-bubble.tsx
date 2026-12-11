import type { Message } from "@workspace/schema"
import { Image } from "expo-image"
import { fontFamily } from "@workspace/ui-tokens"
import { Pressable, Text as RNText, View } from "react-native"

import { Icon } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { clockTime, duration } from "@/inbox/format"
import { useTokens } from "@/hooks/use-tokens"
import type { MediaViewerParams } from "@/inbox/navigation"
import { cn } from "@/lib/cn"

const TILE_WIDTH = 232
/** Tall media is narrowed so one portrait photo doesn't fill the screen. */
const TILE_MAX_HEIGHT = 280
const white = "#FFFFFF"
const scrim = "rgba(0, 0, 0, 0.45)"

type BubbleProps = {
  item: Message
  mine: boolean
  /** Continues a run from the same sender: tighter spacing and no tail corner. */
  continuesNewer: boolean
  onOpenMedia: (params: Omit<MediaViewerParams, "title" | "subtitle">) => void
}

/** A tile's size from the media's own shape, kept between portrait 3:4 and landscape 16:9. */
function tileSize(media: Message["media"], fallback: number) {
  const ratio =
    media?.width && media.height
      ? Math.min(16 / 9, Math.max(3 / 4, media.width / media.height))
      : fallback
  return {
    width: Math.min(TILE_WIDTH, Math.round(TILE_MAX_HEIGHT * ratio)),
    aspectRatio: ratio,
  }
}

/**
 * One message, as the canvas draws it: ink for yours, a white card with a hairline for theirs,
 * 18pt corners with a 4pt tail on the last of a run. The time sits under the run (`RunStamp`).
 */
export function MessageBubble({
  item,
  mine,
  continuesNewer,
  onOpenMedia,
}: BubbleProps) {
  const { color } = useTokens()
  const media = item.media
  const photo = item.kind === "image" ? media?.variants?.full : undefined
  const preview =
    item.kind === "image" ? (media?.variants?.card ?? photo) : undefined
  const playback = item.kind === "video" ? media?.playbackUrl : undefined
  const hasMedia = !!photo || !!playback
  const processing =
    media?.status === "pending" || media?.status === "processing"
  const unavailable =
    (item.kind === "image" && !photo) ||
    (item.kind === "video" && !playback) ||
    item.kind === "audio" ||
    item.kind === "document"
  const tone = mine ? "onInverse" : "default"

  return (
    <View
      style={{ maxWidth: "78%", alignSelf: mine ? "flex-end" : "flex-start" }}
    >
      <View
        style={{
          overflow: "hidden",
          borderRadius: 18,
          borderCurve: "continuous",
          ...(continuesNewer
            ? null
            : mine
              ? { borderBottomRightRadius: 4 }
              : { borderBottomLeftRadius: 4 }),
          backgroundColor: mine ? color.inverse : color.surface,
          borderWidth: mine ? 0 : 1,
          borderColor: color.border,
          ...(hasMedia
            ? { padding: 4 }
            : { paddingVertical: 12, paddingHorizontal: 14 }),
        }}
      >
        {photo ? (
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel={item.body ? `Photo: ${item.body}` : "Photo"}
            accessibilityHint="Opens the photo full screen"
            onPress={() =>
              onOpenMedia({
                kind: "image",
                uri: photo,
                blurhash: media?.blurhash ?? undefined,
                caption: item.body ?? undefined,
              })
            }
          >
            <Image
              source={preview}
              placeholder={
                media?.blurhash ? { blurhash: media.blurhash } : undefined
              }
              contentFit="cover"
              transition={150}
              recyclingKey={item.id}
              style={{ ...tileSize(media, 4 / 3), borderRadius: 14 }}
            />
          </Pressable>
        ) : null}

        {playback ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              media?.durationMs
                ? `Play video, ${duration(media.durationMs)}`
                : "Play video"
            }
            onPress={() =>
              onOpenMedia({
                kind: "video",
                // The MP4 can be kept on the phone; the stream is the fallback until it exists.
                uri: media?.mp4Url ?? playback,
                poster: media?.posterUrl ?? undefined,
                caption: item.body ?? undefined,
              })
            }
          >
            <View
              className="bg-inverse items-center justify-center overflow-hidden"
              style={{ ...tileSize(media, 16 / 9), borderRadius: 14 }}
            >
              {media?.posterUrl ? (
                <Image
                  source={media.posterUrl}
                  placeholder={
                    media.blurhash ? { blurhash: media.blurhash } : undefined
                  }
                  contentFit="cover"
                  recyclingKey={item.id}
                  style={{ position: "absolute", inset: 0 }}
                />
              ) : null}
              <View
                className="rounded-pill items-center justify-center"
                style={{ width: 52, height: 52, backgroundColor: scrim }}
              >
                <Icon name="play" size={22} color={white} />
              </View>
              {media?.durationMs ? (
                <View
                  className="rounded-pill absolute flex-row items-center gap-1 px-2 py-0.5"
                  style={{ left: 8, bottom: 8, backgroundColor: scrim }}
                >
                  <Icon name="video" size={11} color={white} />
                  <Text
                    variant="caption"
                    className="tracking-normal normal-case"
                    style={{ color: white }}
                  >
                    {duration(media.durationMs)}
                  </Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        ) : null}

        {unavailable ? (
          <View
            className={cn(
              "flex-row items-center gap-2",
              hasMedia && "px-2 pt-1"
            )}
          >
            <Icon
              name={item.kind === "video" ? "film" : "photo"}
              size={15}
              tone={mine ? "onInverse" : "textMuted"}
            />
            <Text variant="body-sm" tone={tone}>
              {processing ? "Processing attachment…" : "Attachment unavailable"}
            </Text>
          </View>
        ) : null}

        {item.body ? (
          <RNText
            selectable
            style={[
              {
                fontFamily: fontFamily.body,
                fontSize: 15,
                lineHeight: 21,
                color: mine ? color.onInverse : color.text,
              },
              hasMedia
                ? { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 6 }
                : null,
            ]}
          >
            {item.body}
          </RNText>
        ) : null}
      </View>
    </View>
  )
}

/** "Today", "Yesterday", a weekday or a date between days in a chat. */
export function DayDivider({ label }: { label: string }) {
  const { color } = useTokens()
  return (
    <View className="items-center" accessibilityRole="header">
      <Slate color={color.textMuted} tracking={1}>
        {label}
      </Slate>
    </View>
  )
}

/** Under the last bubble of a run: when it was sent, and "Read" on your newest once seen. */
export function RunStamp({
  iso,
  mine,
  read,
}: {
  iso: string
  mine: boolean
  read: boolean
}) {
  const { color } = useTokens()
  return (
    <View
      style={{
        alignSelf: mine ? "flex-end" : "flex-start",
        marginTop: 4,
        paddingHorizontal: 4,
      }}
    >
      <Slate color={color.textMuted}>
        {read ? `${clockTime(iso)} · Read` : clockTime(iso)}
      </Slate>
    </View>
  )
}

/** The slate label: small caps metadata. */
function Slate({
  children,
  color,
  tracking = 0,
}: {
  children: string
  color: string
  tracking?: number
}) {
  return (
    <RNText
      maxFontSizeMultiplier={1.4}
      style={{
        fontFamily: fontFamily.bodySemibold,
        fontSize: 11,
        lineHeight: 13.3,
        letterSpacing: tracking,
        textTransform: "uppercase",
        fontVariant: ["tabular-nums"],
        color,
      }}
    >
      {children}
    </RNText>
  )
}
