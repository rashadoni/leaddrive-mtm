package com.mtmobileapp

import android.content.Context
import android.graphics.SurfaceTexture
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.view.Surface
import android.view.TextureView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event

/**
 * One short film of «Necə edim?», played from the APK (src/field/res/raw):
 * agents press the button in a clinic with no connection. Android's own
 * player, so no library came for eight films of a few seconds.
 */
class HowToFilmView(private val react: ThemedReactContext) :
  TextureView(react), TextureView.SurfaceTextureListener, LifecycleEventListener {

  private var film: String? = null
  private var playing = true
  private var onScreen = true
  private var player: MediaPlayer? = null
  private var ready = false
  private var surface: Surface? = null
  private var position = 0

  private val audio = react.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
  /** A call came in, or another app speaks: the film waits, and the screen says it waits. */
  private val audioFocus = AudioManager.OnAudioFocusChangeListener { change ->
    if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
      if (ready && player?.isPlaying == true) {
        player?.pause()
        say("paused")
      }
    }
  }

  init {
    surfaceTextureListener = this
    react.addLifecycleEventListener(this)
  }

  fun setFilm(name: String?) {
    if (name == film) return
    film = name
    position = 0
    open()
  }

  fun setPlaying(value: Boolean) {
    playing = value
    follow()
  }

  private fun open() {
    close()
    val name = film ?: return
    val target = surface ?: return
    val id = resources.getIdentifier(name, "raw", context.packageName)
    if (id == 0) {
      say("failed")
      return
    }
    try {
      val next = MediaPlayer()
      player = next
      next.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
          .build(),
      )
      resources.openRawResourceFd(id).use { next.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
      next.setSurface(target)
      next.setOnPreparedListener {
        if (it === player) {
          ready = true
          if (position > 0) it.seekTo(position)
          follow()
        }
      }
      next.setOnCompletionListener {
        if (it === player) {
          releaseAudio()
          say("ended")
        }
      }
      next.setOnErrorListener { failed, _, _ ->
        if (failed === player) {
          close()
          say("failed")
        }
        true
      }
      next.prepareAsync()
    } catch (_: Exception) {
      close()
      say("failed")
    }
  }

  @Suppress("DEPRECATION")
  private fun follow() {
    val current = player ?: return
    if (!ready) return
    if (playing && onScreen) {
      if (!current.isPlaying) {
        audio?.requestAudioFocus(audioFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        // At its end a film starts from the beginning again: «Yenidən bax».
        current.start()
      }
    } else if (current.isPlaying) {
      current.pause()
      releaseAudio()
    }
  }

  @Suppress("DEPRECATION")
  private fun releaseAudio() {
    audio?.abandonAudioFocus(audioFocus)
  }

  private fun close() {
    val old = player ?: return
    if (ready) position = old.currentPosition
    player = null
    ready = false
    releaseAudio()
    old.release()
  }

  fun drop() {
    react.removeLifecycleEventListener(this)
    surfaceTextureListener = null
    close()
    surface?.release()
    surface = null
  }

  private fun say(state: String) {
    UIManagerHelper.getEventDispatcherForReactTag(react, id)
      ?.dispatchEvent(FilmStateEvent(UIManagerHelper.getSurfaceId(this), id, state))
  }

  override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
    surface = Surface(texture)
    open()
  }

  override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) {}

  override fun onSurfaceTextureUpdated(texture: SurfaceTexture) {}

  override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
    close()
    surface?.release()
    surface = null
    return true
  }

  override fun onHostResume() {
    onScreen = true
    follow()
  }

  override fun onHostPause() {
    onScreen = false
    follow()
  }

  override fun onHostDestroy() {
    close()
  }
}

class FilmStateEvent(surfaceId: Int, viewTag: Int, private val state: String) :
  Event<FilmStateEvent>(surfaceId, viewTag) {
  override fun getEventName(): String = NAME

  override fun getEventData(): WritableMap = Arguments.createMap().apply { putString("state", state) }

  // «ended» after «paused» is two facts, not one newer one.
  override fun canCoalesce(): Boolean = false

  companion object {
    const val NAME = "topFilmState"
  }
}

class HowToFilmViewManager : SimpleViewManager<HowToFilmView>() {
  override fun getName(): String = "HowToFilmView"

  override fun createViewInstance(context: ThemedReactContext): HowToFilmView = HowToFilmView(context)

  @ReactProp(name = "film")
  fun setFilm(view: HowToFilmView, film: String?) = view.setFilm(film)

  @ReactProp(name = "playing", defaultBoolean = true)
  fun setPlaying(view: HowToFilmView, playing: Boolean) = view.setPlaying(playing)

  override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
    mutableMapOf(FilmStateEvent.NAME to mutableMapOf("registrationName" to "onFilmState"))

  override fun onDropViewInstance(view: HowToFilmView) {
    view.drop()
    super.onDropViewInstance(view)
  }
}
