import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query"
import { fontFamily } from "@workspace/ui-tokens"
import {
  CHAT_VIDEO_MAX_SECONDS,
  MESSAGE_BODY_MAX,
  type Match,
  type Message,
} from "@workspace/schema"
import { Image } from "expo-image"
import * as ImagePicker from "expo-image-picker"
import { useFocusEffect } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  FlatList,
  Pressable,
  Text as RNText,
  ScrollView,
  TextInput,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useSession } from "@/auth/session-provider"
import { ViewfinderMark } from "@/components/brand/logo"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Screen, useKeyboardInset } from "@/components/ui/screen"
import { ScreenHeader } from "@/components/ui/screen-header"
import { Skeleton, SkeletonHandoff } from "@/components/ui/skeleton"
import { EmptyState, ErrorState, InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { useTokens } from "@/hooks/use-tokens"
import { Avatar } from "@/components/ui/avatar"
import {
  clockTime,
  dayDivider,
  longDate,
  sameDay,
  shortDate,
} from "@/inbox/format"
import { DayDivider, MessageBubble, RunStamp } from "@/inbox/message-bubble"
import { openBrief, openMedia } from "@/inbox/navigation"
import { useConversationRealtime } from "@/inbox/realtime"
import { randomUUID } from "@/lib/uuid"
import { uploadImageFromUri, uploadVideoFromUri } from "@/media/upload"
import { errorMessage, trpc } from "@/trpc/client"
import { queryClient, trpcQuery } from "@/trpc/query-client"
import { displayLine } from "@/theme/display-line"

const replies = [
  "Interested and available",
  "Interested, dates don't work",
  "Send more details",
]
/** Messages from one sender this close together read as one run. */
const RUN_GAP_MS = 5 * 60 * 1000
type Attachment = { uri: string; kind: "image" | "video"; mediaId?: string }

export function ChatThread({
  matchId,
  onBack,
}: {
  matchId: string
  onBack: () => void
}) {
  const { me } = useSession()
  const [focused, setFocused] = useState(false)
  const [body, setBody] = useState("")
  const [attachment, setAttachment] = useState<Attachment>()
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState<string>()
  const [atLatest, setAtLatest] = useState(true)
  const attempt = useRef<{ id: string; body: string; uri?: string } | null>(
    null
  )
  const marked = useRef<string | undefined>(undefined)
  // Bumped to run the mark-read effect again after a failed attempt.
  const [markRetry, setMarkRetry] = useState(0)
  const markFailures = useRef(0)
  const listRef = useRef<FlatList<Message>>(null)
  const { color } = useTokens()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()

  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => setFocused(false)
    }, [])
  )

  const matchOptions = trpcQuery.match.get.queryOptions({ matchId })
  const match = useQuery({ ...matchOptions, refetchOnMount: "always" })
  const conversationId = match.data?.conversationId
  const refresh = useCallback(
    (event: "messages" | "brief") => {
      if (event === "brief") {
        void queryClient.invalidateQueries(
          trpcQuery.match.get.queryFilter({ matchId })
        )
      } else if (conversationId) {
        void queryClient.invalidateQueries(
          trpcQuery.message.list.infiniteQueryFilter({ conversationId })
        )
      }
    },
    [conversationId, matchId]
  )
  const live = useConversationRealtime(conversationId, me?.id, focused, refresh)
  const announce = useRef(live.announce)
  useEffect(() => {
    announce.current = live.announce
  }, [live.announce])

  const messagesOptions = trpcQuery.message.list.infiniteQueryOptions(
    { conversationId: conversationId ?? "" },
    {
      enabled: !!conversationId,
      getNextPageParam: (page) => page.nextCursor,
      refetchInterval: focused && !live.connected ? 8_000 : false,
      refetchOnMount: "always",
    }
  )
  const history = useInfiniteQuery(messagesOptions)
  const newest = history.data?.pages[0]?.messages[0]
  const newestId = newest && newest.senderId !== me?.id ? newest.id : undefined
  const peerReadThroughId = history.data?.pages[0]?.peerReadThroughId
  useEffect(() => {
    markFailures.current = 0
  }, [newestId, focused])
  useEffect(() => {
    if (
      !conversationId ||
      !newestId ||
      !focused ||
      !live.foreground ||
      !atLatest ||
      marked.current === newestId
    )
      return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    void trpc.message.markRead
      .mutate({ conversationId, messageId: newestId })
      .then(() => {
        if (!active) return
        marked.current = newestId
        markFailures.current = 0
        announce.current("read")
        void queryClient.invalidateQueries(trpcQuery.match.list.pathFilter())
      })
      .catch(() => {
        // A dropped request would otherwise leave the chat unread until something else changed.
        // Retry a few times with a growing delay; focusing the thread again starts afresh.
        if (!active || markFailures.current >= 4) return
        markFailures.current += 1
        timer = setTimeout(
          () => setMarkRetry((n) => n + 1),
          2_000 * markFailures.current
        )
      })
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [atLatest, conversationId, focused, live.foreground, markRetry, newestId])

  // The booker shares a brief from the sheet, where this thread's channel is closed. Note the
  // change and tell the talent's open thread once the channel is back.
  const mayAttach = match.data?.counterpart.role === "talent"
  const briefStamp = match.data?.briefAttachedAt
  const seenBrief = useRef<string | null | undefined>(undefined)
  const briefToAnnounce = useRef(false)
  useEffect(() => {
    if (briefStamp === undefined) return
    if (
      mayAttach &&
      seenBrief.current !== undefined &&
      briefStamp !== seenBrief.current
    ) {
      briefToAnnounce.current = true
    }
    seenBrief.current = briefStamp
    if (briefToAnnounce.current && live.connected) {
      announce.current("brief")
      briefToAnnounce.current = false
    }
  }, [briefStamp, live.connected, mayAttach])

  const send = useMutation({
    mutationFn: async () => {
      if (!conversationId)
        throw new Error("Open the conversation before sending.")
      const text = body.trim()
      if (
        attempt.current?.body !== text ||
        attempt.current?.uri !== attachment?.uri
      ) {
        attempt.current = { id: randomUUID(), body: text, uri: attachment?.uri }
      }
      let mediaId = attachment?.mediaId
      if (attachment && !mediaId) {
        const uploaded =
          attachment.kind === "image"
            ? await uploadImageFromUri(attachment.uri)
            : await uploadVideoFromUri(attachment.uri, "chat")
        mediaId = uploaded.id
        setAttachment({ ...attachment, mediaId })
      }
      return trpc.message.send.mutate({
        conversationId,
        clientId: attempt.current!.id,
        body: text,
        kind: attachment?.kind ?? "text",
        mediaId,
      })
    },
    onSuccess: (message) => {
      setBody("")
      setAttachment(undefined)
      attempt.current = null
      live.announce("typing", false)
      queryClient.setQueryData<typeof history.data>(
        messagesOptions.queryKey,
        (current) => {
          if (!current?.pages.length) return current
          const [first, ...older] = current.pages
          if (first!.messages.some((item) => item.id === message.id))
            return current
          return {
            ...current,
            pages: [
              { ...first!, messages: [message, ...first!.messages] },
              ...older,
            ],
          }
        }
      )
      refresh("messages")
      void queryClient.invalidateQueries(trpcQuery.match.list.pathFilter())
      listRef.current?.scrollToOffset({ offset: 0, animated: true })
    },
  })

  async function pickAttachment() {
    setPicking(true)
    setPickError(undefined)
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 1,
      })
      const asset = result.canceled ? undefined : result.assets[0]
      if (!asset) return
      const video = asset.type === "video"
      // Refused before uploading: the original is what the sender pays for in data and time.
      if (
        video &&
        asset.duration &&
        asset.duration > CHAT_VIDEO_MAX_SECONDS * 1000
      ) {
        setPickError(
          `Videos can be up to ${CHAT_VIDEO_MAX_SECONDS / 60} minutes. Trim it in your gallery, then attach it again.`
        )
        return
      }
      send.reset()
      setAttachment({ uri: asset.uri, kind: video ? "video" : "image" })
    } catch {
      setPickError("Could not open your media library.")
    } finally {
      setPicking(false)
    }
  }

  if (!match.data) {
    return (
      <Screen header={<ScreenHeader title="Chat" onBack={onBack} />}>
        {match.isError ? (
          <ErrorState
            message="Could not open this conversation."
            onRetry={() => void match.refetch()}
          />
        ) : (
          <SkeletonHandoff
            loading
            fill
            label="Opening chat"
            skeleton={<MessagesSkeleton />}
          />
        )}
      </Screen>
    )
  }

  const counterpart = match.data.counterpart
  const context = [match.data.projectName, match.data.roleName]
    .filter(Boolean)
    .join(" · ")
  const status = live.typing
    ? "Typing…"
    : live.peerPresent
      ? "In this chat"
      : context
  const header = (
    <View
      style={{
        paddingTop: insets.top + 14,
        paddingHorizontal: 16,
        paddingBottom: 12,
        backgroundColor: color.surface,
        borderBottomWidth: 1,
        borderBottomColor: color.border,
        gap: 12,
      }}
    >
      <View className="flex-row items-center" style={{ gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onBack}
          className="items-center justify-center active:opacity-60"
          style={{ width: 44, height: 44 }}
        >
          <Icon name="chevron-left" size={22} />
        </Pressable>
        <Avatar
          name={counterpart.name}
          size={44}
          present={live.peerPresent}
          imageUrl={counterpart.avatarUrl}
        />
        <View className="flex-1" style={{ gap: 2 }}>
          <RNText
            numberOfLines={1}
            accessibilityRole="header"
            maxFontSizeMultiplier={1.3}
            // Design: 20 on a 20pt line, tracked -0.3.
            style={{
              fontFamily: fontFamily.display,
              ...displayLine(20, 20),
              letterSpacing: -0.3,
              color: color.text,
            }}
          >
            {counterpart.name}
          </RNText>
          {status ? (
            <RNText
              numberOfLines={1}
              accessibilityLiveRegion="polite"
              maxFontSizeMultiplier={1.4}
              style={{
                fontFamily: fontFamily.bodySemibold,
                fontSize: 11,
                lineHeight: 13.3,
                letterSpacing: 0.5,
                textTransform:
                  live.typing || live.peerPresent ? "none" : "uppercase",
                color:
                  live.typing || live.peerPresent
                    ? color.positiveText
                    : color.textMuted,
              }}
            >
              {status}
            </RNText>
          ) : null}
        </View>
      </View>
      {match.data.brief || mayAttach ? <BriefStrip match={match.data} /> : null}
    </View>
  )

  const items = Array.from(
    new Map(
      history.data?.pages
        .flatMap((page) => page.messages)
        .map((item) => [item.id, item])
    ).values()
  )
  const quickReplies = counterpart.role === "booker" && !body && !attachment
  const canSend = !picking && !send.isPending && (!!body.trim() || !!attachment)
  const footer = history.data ? (
    <View
      style={{
        paddingTop: 10,
        paddingHorizontal: 12,
        paddingBottom: keyboard > 0 ? 10 : Math.max(20, insets.bottom - 14),
        backgroundColor: color.surface,
        borderTopWidth: 1,
        borderTopColor: color.border,
        gap: 10,
      }}
    >
      {quickReplies ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8 }}
        >
          {replies.map((reply) => (
            <Pressable
              key={reply}
              accessibilityRole="button"
              accessibilityHint="Puts this reply in the message box"
              disabled={send.isPending}
              className="active:opacity-60"
              style={{
                height: 36,
                justifyContent: "center",
                paddingHorizontal: 14,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: color.border,
              }}
              onPress={() => {
                setBody(reply)
                send.reset()
              }}
            >
              <RNText
                style={{
                  fontFamily: fontFamily.bodySemibold,
                  fontSize: 13,
                  lineHeight: 16,
                  color: color.text,
                }}
              >
                {reply}
              </RNText>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {attachment ? (
        <AttachmentPreview
          attachment={attachment}
          disabled={send.isPending}
          onRemove={() => {
            setAttachment(undefined)
            send.reset()
          }}
        />
      ) : null}
      {send.isError || pickError ? (
        <InlineError
          message={
            pickError ??
            errorMessage(send.error, "Could not send your message.")
          }
        />
      ) : null}
      {send.isPending ? (
        <Text variant="footnote" tone="muted" accessibilityLiveRegion="polite">
          {attachment && !attachment.mediaId
            ? "Uploading attachment…"
            : "Sending…"}
        </Text>
      ) : null}
      <View className="flex-row items-end" style={{ gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Attach photo or video"
          disabled={picking || send.isPending || !!attachment}
          onPress={() => void pickAttachment()}
          className="items-center justify-center active:opacity-60"
          style={{
            width: 44,
            height: 44,
            marginBottom: 1,
            borderRadius: 22,
            borderWidth: 1,
            borderColor: color.border,
            opacity: picking || send.isPending || attachment ? 0.4 : 1,
          }}
        >
          <Icon name="plus" size={20} />
        </Pressable>
        <TextInput
          accessibilityLabel="Message"
          placeholder={
            attachment
              ? "Add a caption"
              : `Message ${counterpart.name.split(" ")[0] || counterpart.name}`
          }
          placeholderTextColor={color.textMuted}
          selectionColor={color.focus}
          multiline
          value={body}
          maxLength={MESSAGE_BODY_MAX}
          editable={!send.isPending}
          // The canvas's 44pt field draws its 1pt border outside, so it shows 46 tall.
          style={{
            flex: 1,
            minHeight: 46,
            maxHeight: 128,
            borderRadius: 23,
            borderWidth: 1,
            borderColor: color.border,
            backgroundColor: color.bg,
            paddingHorizontal: 16,
            paddingTop: 13,
            paddingBottom: 12,
            fontFamily: fontFamily.body,
            fontSize: 15,
            lineHeight: 19,
            color: color.text,
          }}
          onChangeText={(text) => {
            setBody(text)
            live.announce("typing", !!text.trim())
            send.reset()
          }}
          onBlur={() => live.announce("typing", false)}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          disabled={!canSend}
          onPress={() => send.mutate()}
          className="items-center justify-center active:opacity-70"
          style={{
            width: 44,
            height: 44,
            marginBottom: 1,
            borderRadius: 22,
            backgroundColor: color.inverse,
          }}
        >
          {/* Solid like the canvas's button; only the arrow dims until there's something to send. */}
          <View style={{ opacity: canSend ? 1 : 0.4 }}>
            <Icon name="send" size={18} color={color.onInverse} weight="bold" />
          </View>
        </Pressable>
      </View>
    </View>
  ) : undefined

  const openMessageMedia = (
    item: Message,
    params: Parameters<typeof openMedia>[0]
  ) =>
    openMedia({
      ...params,
      title: item.senderId === me?.id ? "You" : counterpart.name,
      subtitle: `${dayDivider(item.createdAt)} at ${clockTime(item.createdAt)}`,
    })

  return (
    <View className="bg-bg flex-1">
      <View style={{ flex: 1, paddingBottom: keyboard }}>
        {header}
        <View style={{ flex: 1, paddingHorizontal: 16 }}>
          {!history.data && history.isError ? (
            <ErrorState
              message="Could not load messages."
              onRetry={() => void history.refetch()}
            />
          ) : (
            <SkeletonHandoff
              loading={!history.data}
              fill
              label="Loading messages"
              skeleton={<MessagesSkeleton />}
            >
              {history.isRefetchError && !history.isFetchNextPageError ? (
                <View style={{ paddingTop: 12 }}>
                  <InlineError message="Messages could not refresh." />
                </View>
              ) : null}
              {items.length === 0 ? (
                <View className="flex-1 gap-6" style={{ paddingTop: 18 }}>
                  <MutualInterestBanner
                    name={counterpart.name}
                    roleName={match.data.roleName}
                    matchedAt={match.data.createdAt}
                  />
                  <EmptyState
                    icon="chat"
                    title={`Say hello to ${counterpart.name}`}
                    body={`You matched on ${shortDate(match.data.createdAt)}.${
                      counterpart.role === "booker"
                        ? " A quick reply below gets things going."
                        : ""
                    }`}
                  />
                </View>
              ) : (
                <FlatList
                  ref={listRef}
                  inverted
                  data={items}
                  keyExtractor={(item) => item.id}
                  // Inverted: paddingTop is the gap above the composer, paddingBottom the one under the header.
                  contentContainerStyle={{ paddingTop: 18, paddingBottom: 18 }}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="interactive"
                  showsVerticalScrollIndicator={false}
                  maintainVisibleContentPosition={{
                    minIndexForVisible: 0,
                    autoscrollToTopThreshold: 60,
                  }}
                  scrollEventThrottle={100}
                  onScroll={({ nativeEvent }) =>
                    setAtLatest(nativeEvent.contentOffset.y < 64)
                  }
                  onEndReached={() => {
                    if (
                      history.hasNextPage &&
                      !history.isFetching &&
                      !history.isFetchNextPageError
                    )
                      void history.fetchNextPage()
                  }}
                  ListFooterComponent={
                    history.isFetchNextPageError ? (
                      <Button
                        label="Retry loading older messages"
                        size="md"
                        variant="secondary"
                        onPress={() => void history.fetchNextPage()}
                      />
                    ) : !history.hasNextPage ? (
                      // The start of the thread (the list is inverted): how the two of them met.
                      <View style={{ paddingBottom: 12 }}>
                        <MutualInterestBanner
                          name={counterpart.name}
                          roleName={match.data.roleName}
                          matchedAt={match.data.createdAt}
                        />
                      </View>
                    ) : null
                  }
                  renderItem={({ item, index }) => {
                    // Newest first: the older neighbour is the next item, the newer one the previous.
                    const older = items[index + 1]
                    const newer = items[index - 1]
                    const firstOfDay =
                      !older || !sameDay(older.createdAt, item.createdAt)
                    const run = (a?: Message, b?: Message) =>
                      !!a &&
                      !!b &&
                      a.senderId === b.senderId &&
                      sameDay(a.createdAt, b.createdAt) &&
                      Math.abs(
                        Date.parse(a.createdAt) - Date.parse(b.createdAt)
                      ) < RUN_GAP_MS
                    const mine = item.senderId === me?.id
                    const endsRun = !run(item, newer)
                    return (
                      <View
                        style={{
                          paddingTop: firstOfDay
                            ? 0
                            : run(older, item)
                              ? 4
                              : 12,
                        }}
                      >
                        {firstOfDay ? (
                          <View style={{ paddingBottom: 12 }}>
                            <DayDivider label={dayDivider(item.createdAt)} />
                          </View>
                        ) : null}
                        <MessageBubble
                          item={item}
                          mine={mine}
                          continuesNewer={!endsRun}
                          onOpenMedia={(params) =>
                            openMessageMedia(item, params)
                          }
                        />
                        {endsRun ? (
                          <RunStamp
                            iso={item.createdAt}
                            mine={mine}
                            read={
                              mine &&
                              item.id === newest?.id &&
                              !!peerReadThroughId &&
                              peerReadThroughId >= item.id
                            }
                          />
                        ) : null}
                      </View>
                    )
                  }}
                />
              )}
            </SkeletonHandoff>
          )}
        </View>
        {footer}
      </View>
    </View>
  )
}

/** Bubbles to come, newest at the foot like the thread. */
function MessagesSkeleton() {
  return (
    <View
      className="flex-1 justify-end"
      style={{ gap: 12, paddingVertical: 18 }}
    >
      {(
        [
          { width: "62%", height: 44 },
          { width: "48%", height: 44, mine: true },
          { width: "74%", height: 66 },
          { width: "38%", height: 44 },
          { width: "66%", height: 66, mine: true },
        ] as const
      ).map((bubble, i) => (
        <Skeleton
          key={i}
          style={{
            width: bubble.width,
            height: bubble.height,
            borderRadius: 18,
            alignSelf: "mine" in bubble ? "flex-end" : "flex-start",
          }}
        />
      ))}
    </View>
  )
}

/**
 * The brief, pinned under the chat header. Names the role when one is shared; otherwise it asks
 * the booker to share one. Opens the brief sheet.
 */
function BriefStrip({ match }: { match: Match }) {
  const { color } = useTokens()
  const brief = match.brief
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        brief
          ? `Role brief: ${brief.roleName}, ${brief.projectName}`
          : "Share a role brief"
      }
      accessibilityHint="Opens the role brief"
      onPress={() => openBrief(match.id)}
      className="flex-row items-center active:opacity-60"
      style={{
        gap: 12,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: color.border,
      }}
    >
      <View className="flex-1" style={{ gap: 2 }}>
        <RNText
          style={{
            fontFamily: fontFamily.bodySemibold,
            fontSize: 11,
            lineHeight: 13.3,
            letterSpacing: 1,
            textTransform: "uppercase",
            color: color.textMuted,
          }}
        >
          {brief ? "Role brief" : "No brief yet"}
        </RNText>
        <RNText
          numberOfLines={1}
          style={{
            fontFamily: fontFamily.bodySemibold,
            fontSize: 14,
            lineHeight: 17,
            color: color.text,
          }}
        >
          {brief
            ? `${brief.roleName} · ${brief.projectName}`
            : "Show the role, dates and rate"}
        </RNText>
      </View>
      <View>
        <RNText
          style={{
            fontFamily: fontFamily.bodySemibold,
            fontSize: 14,
            lineHeight: 17,
            color: color.text,
          }}
        >
          {brief ? "View" : "Share"}
        </RNText>
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 17.6,
            height: 1.3,
            backgroundColor: color.text,
          }}
        />
      </View>
    </Pressable>
  )
}

function AttachmentPreview({
  attachment,
  disabled,
  onRemove,
}: {
  attachment: Attachment
  disabled: boolean
  onRemove: () => void
}) {
  return (
    <View
      className="bg-surfaceMuted flex-row items-center gap-3 rounded-lg p-2"
      style={{ borderCurve: "continuous" }}
    >
      {attachment.kind === "image" ? (
        <Image
          source={attachment.uri}
          contentFit="cover"
          style={{ width: 48, height: 48, borderRadius: 8 }}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View className="bg-inverse h-12 w-12 items-center justify-center rounded-sm">
          <Icon name="play" size={18} tone="onInverse" />
        </View>
      )}
      <View className="flex-1">
        <Text variant="label">
          {attachment.kind === "image" ? "Photo" : "Video"}
        </Text>
        <Text variant="footnote" tone="muted">
          {attachment.mediaId ? "Uploaded" : "Sends with your message"}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Remove attachment"
        disabled={disabled}
        hitSlop={8}
        onPress={onRemove}
        className="h-11 w-11 items-center justify-center"
        style={{ opacity: disabled ? 0.4 : 1 }}
      >
        <Icon name="close" size={18} tone="textMuted" />
      </Pressable>
    </View>
  )
}

/**
 * Where every thread starts: both sides said yes. The viewfinder mark on Safelight's soft tint,
 * the one place the brand mark appears inside a conversation.
 */
function MutualInterestBanner({
  name,
  roleName,
  matchedAt,
}: {
  name: string
  roleName: string | null
  matchedAt: string
}) {
  const { color } = useTokens()
  const first = name.split(" ")[0] || name
  const line = `You and ${first} both want to talk${roleName ? ` about ${roleName}` : ""}. ${longDate(matchedAt)}.`
  return (
    <View
      accessible
      accessibilityLabel={`Mutual interest. ${line}`}
      className="flex-row items-center"
      style={{
        gap: 12,
        padding: 14,
        borderWidth: 1,
        borderColor: color.text,
        backgroundColor: color.surface,
      }}
    >
      <ViewfinderMark size={28} color={color.text} dotColor={color.accent} />
      <View className="flex-1" style={{ gap: 3 }}>
        <RNText
          style={{
            fontFamily: fontFamily.bodySemibold,
            fontSize: 15,
            lineHeight: 18,
            color: color.text,
          }}
        >
          Mutual interest
        </RNText>
        <RNText
          style={{
            fontFamily: fontFamily.body,
            fontSize: 13,
            lineHeight: 18.2,
            color: color.textMuted,
          }}
        >
          {line}
        </RNText>
      </View>
    </View>
  )
}
