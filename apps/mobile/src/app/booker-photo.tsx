import { router } from "expo-router"
import { useEffect, useRef } from "react"

import { AVATAR_UPLOAD_WIDTH, useSetBookerAvatar } from "@/booker/avatar"
import { mediaApi } from "@/media/api"
import { PhotoCropper, usePendingCrop } from "@/media/photo-cropper"

/** Crop the booker's profile photo to a circle, then upload and save it. */
export default function BookerPhotoScreen() {
  const job = usePendingCrop()
  const { setAvatar } = useSetBookerAvatar()
  // Closing the screen mid-upload cancels: the photo isn't set (the sweep deletes the upload).
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    return () => {
      closed.current = true
    }
  }, [])

  if (!job) return null
  return (
    <PhotoCropper
      images={job.images}
      aspect={1}
      round
      actionLabel="Save photo"
      onCropped={async ([uri]) => {
        if (!uri) return
        const media = await mediaApi.uploadImageFromUri(uri, { width: AVATAR_UPLOAD_WIDTH })
        if (closed.current) return
        await setAvatar(media.id)
        if (!closed.current) router.back()
      }}
    />
  )
}
