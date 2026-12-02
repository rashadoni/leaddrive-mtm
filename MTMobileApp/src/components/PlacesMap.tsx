import React, { useMemo, useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import { WebView } from "react-native-webview"
import { useTranslation } from "react-i18next"
import { api } from "../services/api"
import { useBootstrapStore } from "../store/bootstrap"
import { fieldTheme, themed, useFieldColorScheme } from "../theme/fieldTheme"
import { CARTO_TILE_WEBVIEW_ORIGINS } from "../screens/maps/carto-tiles"
import { buildPlacesMapDocument, drawablePlacesMapPoints, type PlacesMapPoint } from "../screens/maps/places-map"

/**
 * A small still map of a few named points (screens/maps/places-map.ts): the
 * «Buradayam» point of the agent, the old and the new workplace on the
 * manager's approval card. It sits inside a scrolling page, so it takes no
 * touch at all — the page scrolls over it.
 */
export default function PlacesMap({ points, height = 140, testID }: {
  points: ReadonlyArray<PlacesMapPoint | null | undefined>
  height?: number
  testID?: string
}) {
  const { t, i18n } = useTranslation()
  const colorScheme = useFieldColorScheme()
  const tileApiKey = useBootstrapStore((state) => state.data?.maps?.cartoBasemapsApiKey ?? null)
  const [failed, setFailed] = useState(false)
  // The points by value: a parent that builds a new array on every render does not reload the map.
  const pointsKey = JSON.stringify(drawablePlacesMapPoints(points))
  const drawn = useMemo<PlacesMapPoint[]>(() => JSON.parse(pointsKey), [pointsKey])
  const document = useMemo(() => (drawn.length ? buildPlacesMapDocument(drawn, {
    language: i18n.language,
    accessibilityLabel: t("workplacePlace.mapAccessibility"),
    loading: t("managerShell.liveMapLoading"),
    unavailable: t("managerShell.liveMapTilesUnavailable"),
    attribution: t("managerShell.liveMapAttribution"),
  }, {
    ground: fieldTheme.color.surfaceStrong,
    grid: fieldTheme.color.line,
    surface: fieldTheme.color.surface,
    ink: fieldTheme.color.ink,
    onColor: fieldTheme.color.onColor,
    old: fieldTheme.color.blue,
    new: fieldTheme.color.primary,
    agent: fieldTheme.color.primaryStrong,
  }, { apiKey: tileApiKey }) : null),
  // The palette is read inside: a switch of the phone's theme draws the map again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [drawn, colorScheme, i18n.language, t, tileApiKey])
  // A CARTO key is bound to the tenant's web origin; without a key stay sandboxed.
  const tileOrigin = tileApiKey ? api.serverOrigin() : null
  const source = useMemo(() => (document ? { html: document, baseUrl: tileOrigin ? `${tileOrigin}/` : "about:blank" } : null), [document, tileOrigin])
  const origins = useMemo(() => (tileOrigin ? [...CARTO_TILE_WEBVIEW_ORIGINS, tileOrigin] : CARTO_TILE_WEBVIEW_ORIGINS), [tileOrigin])

  if (!source) return null
  if (failed) {
    return (
      <View style={[styles.frame, styles.fallback]} testID={testID}>
        {drawn.map((point) => (
          <Text key={`${point.tone}-${point.label}`} style={styles.fallbackText}>
            {point.label}: {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
          </Text>
        ))}
      </View>
    )
  }
  return (
    <View style={[styles.frame, { height }]} pointerEvents="none" testID={testID}>
      <WebView
        source={source}
        originWhitelist={origins}
        javaScriptEnabled
        domStorageEnabled={false}
        cacheEnabled
        allowFileAccess={false}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        setSupportMultipleWindows={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        onShouldStartLoadWithRequest={(request) => request.url === "about:blank"}
        onError={() => setFailed(true)}
        accessibilityLabel={t("workplacePlace.mapAccessibility")}
        style={styles.webView}
      />
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  frame: { overflow: "hidden", borderRadius: fieldTheme.radius.sm, borderWidth: 1, borderColor: fieldTheme.color.border, backgroundColor: fieldTheme.color.surfaceStrong },
  webView: { flex: 1, backgroundColor: fieldTheme.color.surfaceStrong },
  fallback: { gap: 4, padding: fieldTheme.space.md },
  fallbackText: { color: fieldTheme.color.inkMuted, fontSize: 12, lineHeight: 17 },
}))
