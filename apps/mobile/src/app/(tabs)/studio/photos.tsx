import { PHOTO_SLOTS } from "@workspace/schema"

import { LoadingState } from "@/components/ui/states"
import { EditorScreen } from "@/studio/editors/kit"
import { PhotosGrid } from "@/studio/photos-grid"
import { useStudio } from "@/studio/studio-provider"

/** The talent's photos: add, crop, reorder and remove. Changes save as they happen. */
export default function PhotosScreen() {
  const { state } = useStudio()
  if (!state) return <LoadingState screen />
  return (
    <EditorScreen title="Photos" intro={`Up to ${PHOTO_SLOTS}. The first one is your Main photo, and the studio's cover.`}>
      <PhotosGrid state={state} />
    </EditorScreen>
  )
}
