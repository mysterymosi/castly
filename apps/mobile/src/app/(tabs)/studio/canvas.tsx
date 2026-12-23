import { LoadingState } from "@/components/ui/states"
import { CanvasCard } from "@/studio/canvas-card"
import { EditorScreen } from "@/studio/editors/kit"
import { useStudio } from "@/studio/studio-provider"

/** The deck card's canvas: what plays behind the talent's name. */
export default function CanvasScreen() {
  const { state } = useStudio()
  if (!state) return <LoadingState screen />
  return (
    <EditorScreen title="Canvas" intro="A short video or photo behind your name on the deck.">
      <CanvasCard state={state} />
    </EditorScreen>
  )
}
