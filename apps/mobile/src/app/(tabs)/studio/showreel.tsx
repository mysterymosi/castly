import { LoadingState } from "@/components/ui/states"
import { EditorScreen } from "@/studio/editors/kit"
import { ShowreelField } from "@/studio/showreel-card"
import { useStudio } from "@/studio/studio-provider"

/** The one showreel video. Uploads keep going if the talent leaves the screen. */
export default function ShowreelScreen() {
  const { state } = useStudio()
  if (!state) return <LoadingState screen />
  return (
    <EditorScreen title="Showreel" intro="One video of your best work. Bookers who filter for a showreel can then find you.">
      <ShowreelField state={state} />
    </EditorScreen>
  )
}
