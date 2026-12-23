import { useMutation, useQuery } from "@tanstack/react-query"
import { savedFilterNameSchema, type SavedFilter, type SavedFilterListItem, type TalentFilters } from "@workspace/schema"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { errorMessage } from "@/auth/session-provider"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { BarSkeleton, SkeletonHandoff } from "@/components/ui/skeleton"
import { InlineError } from "@/components/ui/states"
import { Text } from "@/components/ui/text"
import { TextField } from "@/components/ui/text-field"
import { queryClient, trpcQuery } from "@/trpc/query-client"

const api = trpcQuery.search.savedFilters

/**
 * `unavailable`: attribute keys the panel can't edit for this role and these categories. Replacing
 * a set keeps its stored values for those keys instead of dropping them.
 */
export function SavedFilters({ roleId, current, unavailable, onLoad }: {
  roleId: string | null
  current: TalentFilters | null
  unavailable: ReadonlySet<string>
  onLoad: (saved: SavedFilter) => void
}) {
  const list = useQuery(api.list.queryOptions())
  const refresh = () => queryClient.invalidateQueries({ queryKey: api.list.queryKey() })
  const create = useMutation(api.create.mutationOptions({ onSuccess: refresh }))
  const update = useMutation(api.update.mutationOptions({ onSuccess: refresh }))
  const remove = useMutation(api.delete.mutationOptions({ onSuccess: refresh }))
  const pending = create.isPending || update.isPending || remove.isPending
  const [editor, setEditor] = useState<SavedFilterListItem | "new" | null>(null)
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const parsedName = savedFilterNameSchema.safeParse(name)

  function edit(next: SavedFilterListItem | "new" | null) {
    setEditor(next)
    setName(next && next !== "new" ? next.name : "")
    setError(null)
    setConfirmDelete(false)
  }

  async function run(action: () => Promise<unknown>, fallback: string) {
    setError(null)
    try {
      await action()
      edit(null)
    } catch (cause) {
      setError(errorMessage(cause, fallback))
    }
  }

  if (editor && editor !== "new" && confirmDelete) {
    return (
      <>
        <Text>Delete “{editor.name}” from saved filters?</Text>
        {error ? <InlineError message={error} /> : null}
        <Button label="Delete filter set" variant="destructive" loading={remove.isPending}
          onPress={() => void run(() => remove.mutateAsync({ id: editor.id }), "Could not delete filter set")} />
        <Button label="Cancel" variant="ghost" disabled={pending} onPress={() => {
          setConfirmDelete(false)
          setError(null)
        }} />
      </>
    )
  }

  if (editor) {
    const existing = editor === "new" ? null : editor
    const canSaveName = parsedName.success && (existing ? parsedName.data !== existing.name : current !== null)
    const keep = Object.keys(existing?.filters?.attributes ?? {}).filter((key) => unavailable.has(key))
    const renaming = update.isPending && update.variables?.name !== undefined
    const replacing = update.isPending && update.variables?.filters !== undefined
    return (
      <>
        <TextField label="Filter set name" value={name} maxLength={80} editable={!pending} onChangeText={setName} />
        {error ? <InlineError message={error} /> : null}
        <Button label={existing ? "Save name" : "Save filter set"} disabled={!canSaveName || pending}
          loading={existing ? renaming : create.isPending} onPress={() => {
            if (!parsedName.success) return
            if (existing) {
              void run(() => update.mutateAsync({ id: existing.id, name: parsedName.data }), "Could not rename filter set")
            } else if (current) {
              void run(() => create.mutateAsync({ roleId, name: parsedName.data, filters: current }), "Could not save filters")
            }
          }} />
        {existing ? (
          <>
            {existing.filters === null ? (
              <Text variant="footnote" tone="muted">This set was saved with filters Castly no longer supports. Replace them or delete the set.</Text>
            ) : null}
            <Button label="Replace with current filters" size="md" variant="secondary" disabled={pending || !current}
              loading={replacing} onPress={() => {
                if (current) {
                  void run(() => update.mutateAsync({ id: existing.id, roleId, filters: current, keepAttributes: keep, replacesQuery: true }),
                    "Could not replace filter set")
                }
              }} />
            {keep.length > 0 ? (
              <Text variant="footnote" tone="muted">
                Saved attributes that aren’t available for this role stay in the set.
              </Text>
            ) : null}
            <Button label="Delete filter set" size="md" variant="ghost" disabled={pending} onPress={() => {
              setConfirmDelete(true)
              setError(null)
            }} />
          </>
        ) : null}
        <Button label="Back to saved filters" size="md" variant="ghost" disabled={pending} onPress={() => edit(null)} />
      </>
    )
  }

  return (
    <>
      <Button label="Save current filters" icon="plus" variant="secondary" disabled={!current} onPress={() => edit("new")} />
      {list.isError || list.fetchStatus === "paused" ? (
        <>
          <InlineError message={errorMessage(list.error, "Connect to load saved filters")} />
          <Button label="Retry" size="md" variant="secondary" onPress={() => void list.refetch()} />
        </>
      ) : null}
      {list.data || !(list.isError || list.fetchStatus === "paused") ? (
        <SkeletonHandoff loading={!list.data} label="Loading saved filters" skeleton={<BarSkeleton count={3} height={58} />}>
          <View className="gap-3">
            {list.data?.length === 0 ? <Text tone="muted">No saved filter sets yet.</Text> : null}
            {list.data?.map((saved) => {
              const { filters } = saved
              return (
              <View key={saved.id} className="min-h-14 flex-row items-center gap-2 rounded-lg border border-border px-3">
                {filters ? (
                  <Pressable className="min-h-11 flex-1 flex-row items-center gap-2 py-2" accessibilityRole="button"
                    accessibilityLabel={`Load ${saved.name}`} onPress={() => onLoad({ ...saved, filters })}>
                    <Text variant="body-strong" className="flex-1">{saved.name}</Text>
                    <Icon name="chevron-right" size={16} tone="textMuted" />
                  </Pressable>
                ) : (
                  <View className="min-h-11 flex-1 justify-center py-2">
                    <Text variant="body-strong">{saved.name}</Text>
                    <Text variant="footnote" tone="muted">Out of date. Edit to replace or delete it.</Text>
                  </View>
                )}
                <Button label="Edit" accessibilityLabel={`Edit ${saved.name}`} variant="ghost" size="md" onPress={() => edit(saved)} />
              </View>
              )
            })}
          </View>
        </SkeletonHandoff>
      ) : null}
    </>
  )
}
