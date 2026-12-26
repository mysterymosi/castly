import type { ColorRole } from "@workspace/ui-tokens"
import type { Icon as PhosphorIcon, IconWeight } from "phosphor-react-native"
// One file per icon: the package's index pulls in all ~1,500 icons, and Metro doesn't tree-shake.
import { ArrowClockwiseIcon } from "phosphor-react-native/src/icons/ArrowClockwise"
import { GearSixIcon } from "phosphor-react-native/src/icons/GearSix"
import { BellIcon } from "phosphor-react-native/src/icons/Bell"
import { ArrowsLeftRightIcon } from "phosphor-react-native/src/icons/ArrowsLeftRight"
import { ArrowDownIcon } from "phosphor-react-native/src/icons/ArrowDown"
import { ArrowRightIcon } from "phosphor-react-native/src/icons/ArrowRight"
import { ArrowUpIcon } from "phosphor-react-native/src/icons/ArrowUp"
import { ArrowUUpLeftIcon } from "phosphor-react-native/src/icons/ArrowUUpLeft"
import { BookmarkSimpleIcon } from "phosphor-react-native/src/icons/BookmarkSimple"
import { BriefcaseIcon } from "phosphor-react-native/src/icons/Briefcase"
import { CalendarBlankIcon } from "phosphor-react-native/src/icons/CalendarBlank"
import { CardsIcon } from "phosphor-react-native/src/icons/Cards"
import { CaretDownIcon } from "phosphor-react-native/src/icons/CaretDown"
import { CaretLeftIcon } from "phosphor-react-native/src/icons/CaretLeft"
import { CaretRightIcon } from "phosphor-react-native/src/icons/CaretRight"
import { CaretUpIcon } from "phosphor-react-native/src/icons/CaretUp"
import { ChatCircleIcon } from "phosphor-react-native/src/icons/ChatCircle"
import { ChatsCircleIcon } from "phosphor-react-native/src/icons/ChatsCircle"
import { CheckIcon } from "phosphor-react-native/src/icons/Check"
import { ClockIcon } from "phosphor-react-native/src/icons/Clock"
import { CodeIcon } from "phosphor-react-native/src/icons/Code"
import { CurrencyNgnIcon } from "phosphor-react-native/src/icons/CurrencyNgn"
import { EnvelopeSimpleIcon } from "phosphor-react-native/src/icons/EnvelopeSimple"
import { ExportIcon } from "phosphor-react-native/src/icons/Export"
import { EyeIcon } from "phosphor-react-native/src/icons/Eye"
import { EyeSlashIcon } from "phosphor-react-native/src/icons/EyeSlash"
import { FileTextIcon } from "phosphor-react-native/src/icons/FileText"
import { FilmSlateIcon } from "phosphor-react-native/src/icons/FilmSlate"
import { FilmStripIcon } from "phosphor-react-native/src/icons/FilmStrip"
import { FlagIcon } from "phosphor-react-native/src/icons/Flag"
import { GlobeIcon } from "phosphor-react-native/src/icons/Globe"
import { ImagesIcon } from "phosphor-react-native/src/icons/Images"
import { LeafIcon } from "phosphor-react-native/src/icons/Leaf"
import { ListBulletsIcon } from "phosphor-react-native/src/icons/ListBullets"
import { LockSimpleIcon } from "phosphor-react-native/src/icons/LockSimple"
import { MapPinIcon } from "phosphor-react-native/src/icons/MapPin"
import { PasswordIcon } from "phosphor-react-native/src/icons/Password"
import { PlayIcon } from "phosphor-react-native/src/icons/Play"
import { PlusIcon } from "phosphor-react-native/src/icons/Plus"
import { SealCheckIcon } from "phosphor-react-native/src/icons/SealCheck"
import { SignOutIcon } from "phosphor-react-native/src/icons/SignOut"
import { SlidersHorizontalIcon } from "phosphor-react-native/src/icons/SlidersHorizontal"
import { SparkleIcon } from "phosphor-react-native/src/icons/Sparkle"
import { SquaresFourIcon } from "phosphor-react-native/src/icons/SquaresFour"
import { StackIcon } from "phosphor-react-native/src/icons/Stack"
import { StarIcon } from "phosphor-react-native/src/icons/Star"
import { TextAlignLeftIcon } from "phosphor-react-native/src/icons/TextAlignLeft"
import { UserCircleIcon } from "phosphor-react-native/src/icons/UserCircle"
import { VideoCameraIcon } from "phosphor-react-native/src/icons/VideoCamera"
import { WarningIcon } from "phosphor-react-native/src/icons/Warning"
import { XIcon } from "phosphor-react-native/src/icons/X"
import { MaskHappyIcon } from "phosphor-react-native/src/icons/MaskHappy"
import { CameraIcon } from "phosphor-react-native/src/icons/Camera"
import { PersonSimpleTaiChiIcon } from "phosphor-react-native/src/icons/PersonSimpleTaiChi"
import { PaintBrushIcon } from "phosphor-react-native/src/icons/PaintBrush"
import { ApertureIcon } from "phosphor-react-native/src/icons/Aperture"
import { DotsThreeIcon } from "phosphor-react-native/src/icons/DotsThree"
import { NotePencilIcon } from "phosphor-react-native/src/icons/NotePencil"
import { MicrophoneIcon } from "phosphor-react-native/src/icons/Microphone"
import { HandPalmIcon } from "phosphor-react-native/src/icons/HandPalm"
import { MagnifyingGlassIcon } from "phosphor-react-native/src/icons/MagnifyingGlass"
import { View } from "react-native"

import { useTokens } from "@/hooks/use-tokens"

/**
 * One icon family on every platform: Phosphor (MIT), Regular weight, as on the canvas. The names
 * are the app's own, so a glyph can change here without touching a screen.
 */
const icons = {
  "chevron-left": CaretLeftIcon,
  "chevron-right": CaretRightIcon,
  "chevron-up": CaretUpIcon,
  "chevron-down": CaretDownIcon,
  "arrow-right": ArrowRightIcon,
  "arrow-down": ArrowDownIcon,
  close: XIcon,
  check: CheckIcon,
  plus: PlusIcon,
  eye: EyeIcon,
  "eye-off": EyeSlashIcon,
  person: UserCircleIcon,
  studio: SquaresFourIcon,
  video: VideoCameraIcon,
  photo: ImagesIcon,
  location: MapPinIcon,
  filters: SlidersHorizontalIcon,
  sparkle: SparkleIcon,
  layers: StackIcon,
  card: CardsIcon,
  lock: LockSimpleIcon,
  passcode: PasswordIcon,
  clock: ClockIcon,
  mail: EnvelopeSimpleIcon,
  chat: ChatsCircleIcon,
  message: ChatCircleIcon,
  send: ArrowUpIcon,
  star: StarIcon,
  bookmark: BookmarkSimpleIcon,
  share: ExportIcon,
  briefcase: BriefcaseIcon,
  brief: FileTextIcon,
  warning: WarningIcon,
  refresh: ArrowClockwiseIcon,
  logout: SignOutIcon,
  verified: SealCheckIcon,
  code: CodeIcon,
  text: TextAlignLeftIcon,
  globe: GlobeIcon,
  calendar: CalendarBlankIcon,
  money: CurrencyNgnIcon,
  list: ListBulletsIcon,
  film: FilmStripIcon,
  clapperboard: FilmSlateIcon,
  play: PlayIcon,
  "data-saver": LeafIcon,
  undo: ArrowUUpLeftIcon,
  flag: FlagIcon,
  settings: SlidersHorizontalIcon,
  gear: GearSixIcon,
  bell: BellIcon,
  swap: ArrowsLeftRightIcon,
  mask: MaskHappyIcon,
  camera: CameraIcon,
  dance: PersonSimpleTaiChiIcon,
  brush: PaintBrushIcon,
  aperture: ApertureIcon,
  more: DotsThreeIcon,
  note: NotePencilIcon,
  mic: MicrophoneIcon,
  search: MagnifyingGlassIcon,
  hand: HandPalmIcon,
} as const satisfies Record<string, PhosphorIcon>

export type IconName = keyof typeof icons

/** Glyphs that read as solid shapes, as their SF Symbol (`.fill`) did. */
const solid: Partial<Record<IconName, IconWeight>> = { play: "fill" }

type IconProps = {
  name: IconName
  size?: number
  tone?: ColorRole
  color?: string
  /** Bold unless the glyph is solid by design; `regular` for large decorative glyphs, `fill` for selected states. */
  weight?: IconWeight
}

export function Icon({ name, size = 22, tone = "text", color, weight }: IconProps) {
  const { color: tokens } = useTokens()
  const Glyph = icons[name]
  return (
    // Decorative: the control around it carries the label.
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <Glyph size={size} color={color ?? tokens[tone]} weight={weight ?? solid[name] ?? "bold"} />
    </View>
  )
}
