import React, { useState } from "react"
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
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

function HowToFilmWindow({ film, onClose }: { film: HowToFilm; onClose: () => void }) {
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const [state, setState] = useState<"playing" | HowToFilmState>("playing")
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const frame = filmFrame(room)
  const playing = state === "playing"
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View testID="how-to-film" style={[styles.window, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.heading}>
          <Text style={styles.title} accessibilityRole="header" numberOfLines={2}>{t(`howTo.films.${film}`)}</Text>
          <Pressable accessibilityRole="button" testID="how-to-close" hitSlop={6} onPress={onClose} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <Icon name="close" size={20} color={fieldTheme.color.ink} />
            <Text style={styles.closeText}>{t("howTo.close")}</Text>
          </Pressable>
        </View>
        <View
          style={styles.room}
          onLayout={({ nativeEvent: { layout } }) => setRoom({ width: layout.width, height: layout.height })}
        >
          {state === "failed" ? (
            <Text style={styles.failed} accessibilityLiveRegion="polite">{t("howTo.failed")}</Text>
          ) : frame.width > 0 ? (
            <View style={[styles.frame, frame]}>
              <HowToFilmView
                film={HOW_TO_FILMS[film]}
                playing={playing}
                onFilmState={(event) => setState(event.nativeEvent.state)}
                style={frame}
                accessible
                accessibilityLabel={t(`howTo.films.${film}`)}
              />
            </View>
          ) : null}
        </View>
        {state === "failed" ? null : (
          <Pressable
            accessibilityRole="button"
            testID="how-to-play"
            onPress={() => setState(playing ? "paused" : "playing")}
            style={({ pressed }) => [styles.play, !playing && styles.playFilled, pressed && styles.pressed]}
          >
            <Icon
              name={playing ? "pause" : state === "ended" ? "refresh" : "play"}
              size={20}
              color={playing ? fieldTheme.color.primaryStrong : fieldTheme.color.onColor}
            />
            <Text style={[styles.playText, !playing && styles.playTextFilled]}>
              {t(playing ? "howTo.pause" : state === "ended" ? "howTo.again" : "howTo.resume")}
            </Text>
          </Pressable>
        )}
      </View>
    </Modal>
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
  window: { flex: 1, paddingHorizontal: 16, gap: 10, backgroundColor: fieldTheme.color.canvas },
  heading: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { flex: 1, color: fieldTheme.color.ink, fontSize: 20, lineHeight: 26, fontWeight: "900" },
  close: {
    minHeight: 44,
    paddingLeft: 11,
    paddingRight: 15,
    borderRadius: fieldTheme.radius.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: fieldTheme.color.surfaceStrong,
  },
  closeText: { color: fieldTheme.color.ink, fontSize: 15, fontWeight: "800" },
  room: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: { overflow: "hidden", borderRadius: 18, backgroundColor: fieldTheme.color.surfaceStrong },
  failed: { color: fieldTheme.color.inkMuted, fontSize: 15, lineHeight: 21, textAlign: "center", paddingHorizontal: 24 },
  play: {
    minHeight: 50,
    borderRadius: fieldTheme.radius.md,
    borderWidth: 1,
    borderColor: fieldTheme.color.primaryStrong,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: fieldTheme.color.surface,
  },
  playFilled: { backgroundColor: fieldTheme.color.primaryStrong },
  playText: { color: fieldTheme.color.primaryStrong, fontSize: 16, fontWeight: "900" },
  playTextFilled: { color: fieldTheme.color.onColor },
  pressed: { opacity: 0.8 },
}))
