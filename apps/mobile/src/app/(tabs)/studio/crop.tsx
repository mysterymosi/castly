import { router } from "expo-router"

import { PhotoCropper, usePendingCrop } from "@/media/photo-cropper"
import { useUploadQueue } from "@/media/upload-queue-provider"

/** Crop picked photos to 4:5 before they upload (studio photo grid). */
export default function CropScreen() {
  const job = usePendingCrop()
  const { enqueuePhotos } = useUploadQueue()
  if (!job) return null
  const count = job.images.length
  return (
    <PhotoCropper
      images={job.images}
      // Only the first image can land in slot 1.
      mainIndex={job.firstSlot === 0 ? 0 : null}
      actionLabel={job.replaceMediaId ? "Replace" : count > 1 ? `Upload ${count} photos` : "Upload"}
      onCropped={(uris) => {
        enqueuePhotos(uris, job.replaceMediaId)
        router.back()
      }}
    />
  )
}
