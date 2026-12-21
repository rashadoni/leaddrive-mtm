import { requireNativeComponent, type NativeSyntheticEvent, type ViewProps } from "react-native"

export type HowToFilmState = "ended" | "paused" | "failed"

/** android/…/HowToFilmView.kt */
const HowToFilmView = requireNativeComponent<ViewProps & {
  film: string
  playing: boolean
  onFilmState: (event: NativeSyntheticEvent<{ state: HowToFilmState }>) => void
}>("HowToFilmView")

export default HowToFilmView
