package com.p2pvideocall.p2pcall.bridge

import android.content.Context
import android.view.View
import android.widget.FrameLayout
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.p2pvideocall.p2pcall.rtc.RtcCounters
import com.p2pvideocall.p2pcall.rtc.RtcRuntime
import com.p2pvideocall.p2pcall.rtc.VideoKind
import com.p2pvideocall.p2pcall.rtc.VideoSinks
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer

/**
 * Shows the local camera or the remote video. It attaches itself to the current track of its [kind] and re-attaches when
 * the track changes (VideoSinks). With no track it stays black. It releases its renderer when it is removed.
 */
class P2PVideoView(context: Context) : FrameLayout(context) {
    private val renderer = SurfaceViewRenderer(context)
    private var kind: VideoKind? = null
    private var initialized = false
    private var mirrorSet = false
    private var mirrorValue = false

    init {
        addView(renderer, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    fun setKind(value: String?) {
        val newKind = when (value) {
            "local" -> VideoKind.LOCAL
            "remote" -> VideoKind.REMOTE
            else -> null
        }
        if (newKind == kind) return
        detach()
        kind = newKind
        attach()
    }

    fun setMirror(value: Boolean) {
        mirrorSet = true
        mirrorValue = value
        applyMirror()
    }

    fun setObjectFit(value: String?) {
        renderer.setScalingType(
            if (value == "contain") RendererCommon.ScalingType.SCALE_ASPECT_FIT else RendererCommon.ScalingType.SCALE_ASPECT_FILL
        )
    }

    fun setOverlay(value: Boolean) {
        renderer.setZOrderMediaOverlay(value)
    }

    private fun applyMirror() {
        renderer.setMirror(if (mirrorSet) mirrorValue else kind == VideoKind.LOCAL)
    }

    private fun attach() {
        val k = kind ?: return
        if (!initialized) {
            renderer.init(RtcRuntime.eglBase(context).eglBaseContext, null)
            renderer.setEnableHardwareScaler(true)
            initialized = true
            RtcCounters.renderers.incrementAndGet()
        }
        applyMirror()
        VideoSinks.addRenderer(k, renderer)
    }

    private fun detach() {
        kind?.let { VideoSinks.removeRenderer(it, renderer) }
    }

    /** Called by the view manager when React Native drops the view. Safe to call twice. */
    fun release() {
        detach()
        kind = null
        if (initialized) {
            renderer.release()
            initialized = false
            RtcCounters.renderers.decrementAndGet()
        }
    }

    // React Native does not lay out native children by itself
    override fun requestLayout() {
        super.requestLayout()
        post(measureAndLayout)
    }

    private val measureAndLayout = Runnable {
        measure(
            View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY)
        )
        layout(left, top, right, bottom)
    }
}

class P2PVideoViewManager : SimpleViewManager<P2PVideoView>() {
    override fun getName() = "P2PVideoView"

    override fun createViewInstance(context: ThemedReactContext) = P2PVideoView(context)

    @ReactProp(name = "kind") fun setKind(view: P2PVideoView, kind: String?) = view.setKind(kind)

    @ReactProp(name = "mirror") fun setMirror(view: P2PVideoView, mirror: Boolean) = view.setMirror(mirror)

    @ReactProp(name = "objectFit") fun setObjectFit(view: P2PVideoView, fit: String?) = view.setObjectFit(fit)

    @ReactProp(name = "zOrderOverlay") fun setOverlay(view: P2PVideoView, overlay: Boolean) = view.setOverlay(overlay)

    override fun onDropViewInstance(view: P2PVideoView) {
        view.release()
        super.onDropViewInstance(view)
    }
}
