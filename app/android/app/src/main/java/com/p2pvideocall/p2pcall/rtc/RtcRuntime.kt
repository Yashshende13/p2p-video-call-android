package com.p2pvideocall.p2pcall.rtc

import android.content.Context
import org.webrtc.EglBase
import org.webrtc.PeerConnectionFactory
import org.webrtc.VideoSink
import org.webrtc.VideoTrack
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicInteger

/** Process-wide WebRTC setup: the library is initialised once and one EGL context is shared by the factory and all video views. */
object RtcRuntime {
    private var initialized = false
    private var egl: EglBase? = null

    @Synchronized
    fun eglBase(context: Context): EglBase {
        if (!initialized) {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(context.applicationContext).createInitializationOptions()
            )
            initialized = true
        }
        return egl ?: EglBase.create().also { egl = it }
    }

    /** Called when the React instance goes away. Views are already gone by then. */
    @Synchronized
    fun releaseEgl() {
        egl?.release()
        egl = null
    }
}

enum class VideoKind { LOCAL, REMOTE }

/**
 * The link between a call's video tracks and the on-screen views. Views come and go with screens, tracks come and go with
 * calls, so neither knows the other: this registry attaches and detaches sinks when either side changes.
 */
object VideoSinks {
    private val sinks = mapOf(VideoKind.LOCAL to CopyOnWriteArraySet<VideoSink>(), VideoKind.REMOTE to CopyOnWriteArraySet<VideoSink>())
    private val tracks = HashMap<VideoKind, VideoTrack?>()

    @Synchronized
    fun addRenderer(kind: VideoKind, sink: VideoSink) {
        sinks.getValue(kind).add(sink)
        tracks[kind]?.let { runCatching { it.addSink(sink) } }
    }

    @Synchronized
    fun removeRenderer(kind: VideoKind, sink: VideoSink) {
        sinks.getValue(kind).remove(sink)
        tracks[kind]?.let { runCatching { it.removeSink(sink) } }
    }

    /** Pass null BEFORE disposing the track, so no renderer keeps a reference to a dead track. */
    @Synchronized
    fun setTrack(kind: VideoKind, track: VideoTrack?) {
        tracks[kind]?.let { old -> sinks.getValue(kind).forEach { runCatching { old.removeSink(it) } } }
        tracks[kind] = track
        track?.let { t -> sinks.getValue(kind).forEach { runCatching { t.addSink(it) } } }
    }

    @Synchronized
    fun hasTrack(kind: VideoKind) = tracks[kind] != null
}

/** Live counts of native objects, shown in the debug panel to prove that everything is released after a call. */
object RtcCounters {
    val peerConnections = AtomicInteger()
    val videoCapturers = AtomicInteger()
    val videoSources = AtomicInteger()
    val audioSources = AtomicInteger()
    val localVideoTracks = AtomicInteger()
    val localAudioTracks = AtomicInteger()
    val remoteVideoTracks = AtomicInteger()
    val renderers = AtomicInteger()
}
