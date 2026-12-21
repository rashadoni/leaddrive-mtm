import React, { useState } from "react"
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native"
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context"
import { useTranslation } from "react-i18next"
import Icon from "react-native-vector-icons/Ionicons"
import { filmFrame, HOW_TO_FILMS, howToFilmsSpoken, type HowToFilm } from "../../how-to/films"
import { fieldTheme, themed, useFieldColorScheme } from "../../theme/fieldTheme"
import HowToFilmView, { type HowToFilmState } from "./HowToFilmView"

/**
 * «Necə edim?» on the screen it is about. The film lies in a window over the
 * screen and asks nothing of it: no navigation, no request, no store. What was
 * typed, the visit and the working day are under it, as they were.
 */
export default function HowToButton({ film, onDark = false }: {
  film: HowToFilm
  /** In a green heading: a white button instead of an outlined one. */
  onDark?: boolean
}) {
  const { t, i18n } = useTranslation()
  useFieldColorScheme()
  const [open, setOpen] = useState(false)
  if (Platform.OS !== "android" || !howToFilmsSpoken(i18n.language)) return null
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={t(`howTo.films.${film}`)}
        testID={`how-to-${film}`}
        hitSlop={6}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.pill, onDark && styles.pillOnDark, pressed && styles.pressed]}
      >
        <Icon name="play-circle" size={19} color={fieldTheme.color.primaryStrong} />
        <Text style={styles.pillText} numberOfLines={1}>{t("howTo.open")}</Text>
      </Pressable>
      {open ? <HowToFilmWindow film={film} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function HowToFilmWindow(props: { film: HowToFilm; onClose: () => void }) {
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={props.onClose}>
      {/* The window lies under Android's bars and the screens do not: it measures the bars itself, or the cross
          stands on the clock (seen on the emulator, 2026-12-21). */}
      <SafeAreaProvider>
        <FilmOverScreen {...props} />
      </SafeAreaProvider>
    </Modal>
  )
}

function FilmOverScreen({ film, onClose }: { film: HowToFilm; onClose: () => void }) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const [state, setState] = useState<"playing" | HowToFilmState>("playing")
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const frame = filmFrame(room)
  const playing = state === "playing"
  return (
    <View testID="how-to-film" style={[styles.window, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("howTo.close")}
        testID="how-to-close"
        hitSlop={8}
        onPress={onClose}
        style={({ pressed }) => [styles.close, pressed && styles.pressed]}
      >
        <Icon name="close" size={26} color={fieldTheme.color.primaryStrong} />
      </Pressable>
      <View
        style={styles.room}
        onLayout={({ nativeEvent: { layout } }) => setRoom({ width: layout.width, height: layout.height })}
      >
        {state === "failed" ? (
          <View style={styles.failed}>
            <Text style={styles.failedText} accessibilityLiveRegion="polite">{t("howTo.failed")}</Text>
          </View>
        ) : frame.width > 0 ? (
          // A tap on the film stops it; it goes on by the button below.
          <Pressable
            testID="how-to-picture"
            accessibilityRole="button"
            accessibilityLabel={`${t(`howTo.films.${film}`)}. ${t(playing ? "howTo.pause" : "howTo.resume")}`}
            onPress={() => setState(playing ? "paused" : "playing")}
            style={[styles.frame, frame]}
          >
            <HowToFilmView
              film={HOW_TO_FILMS[film]}
              playing={playing}
              onFilmState={(event) => setState(event.nativeEvent.state)}
              style={frame}
            />
          </Pressable>
        ) : null}
      </View>
      {/* The place is kept while the film plays, so the picture does not jump. */}
      <View style={styles.below}>
        {playing || state === "failed" ? null : (
          <Pressable
            accessibilityRole="button"
            testID="how-to-play"
            onPress={() => setState("playing")}
            style={({ pressed }) => [styles.play, pressed && styles.pressed]}
          >
            <Icon name={state === "ended" ? "refresh" : "play"} size={20} color={fieldTheme.color.primaryStrong} />
            <Text style={styles.playText}>{t(state === "ended" ? "howTo.again" : "howTo.resume")}</Text>
          </Pressable>
        )}
      </View>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  pill: {
    minHeight: 38,
    paddingLeft: 9,
    paddingRight: 13,
    borderRadius: fieldTheme.radius.pill,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 5,
    flexShrink: 0,
    backgroundColor: fieldTheme.color.surface,
    borderColor: fieldTheme.color.primary,
  },
  pillOnDark: { borderColor: fieldTheme.color.surface },
  pillText: { color: fieldTheme.color.primaryStrong, fontSize: 14, fontWeight: "900" },
  window: { flex: 1, paddingHorizontal: 16, gap: 8, backgroundColor: "rgba(8, 18, 15, 0.78)" },
  close: { width: 44, height: 44, borderRadius: 22, alignSelf: "flex-end", alignItems: "center", justifyContent: "center", backgroundColor: fieldTheme.color.surface },
  room: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: { overflow: "hidden", borderRadius: 14, backgroundColor: fieldTheme.color.surfaceStrong },
  failed: { padding: 24, borderRadius: 14, backgroundColor: fieldTheme.color.surface },
  failedText: { color: fieldTheme.color.ink, fontSize: 15, lineHeight: 21, textAlign: "center" },
  below: { height: 52, alignItems: "center", justifyContent: "center" },
  play: { minHeight: 48, paddingHorizontal: 22, borderRadius: fieldTheme.radius.pill, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: fieldTheme.color.surface },
  playText: { color: fieldTheme.color.primaryStrong, fontSize: 16, fontWeight: "900" },
  pressed: { opacity: 0.8 },
}))
