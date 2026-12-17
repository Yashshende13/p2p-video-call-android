package com.p2pvideocall.p2pcall.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build

/**
 * Audio routing and focus for a call: communication mode, speakerphone, and audio-focus changes (another app starts
 * playing, a phone call rings). Everything it changes is put back in [stop].
 *
 * [onInterruption] is called with began=true when focus is lost (the call must mute the microphone) and began=false when it returns.
 */
class CallAudioManager(
    context: Context,
    private val onInterruption: (began: Boolean, reason: String) -> Unit
) {
    private val audioManager = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    @Volatile var started = false
        private set
    @Volatile var focusHeld = false
        private set
    @Volatile var speakerOn = true
        private set

    private var previousMode = AudioManager.MODE_NORMAL
    private var previousSpeaker = false
    private var focusRequest: AudioFocusRequest? = null

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS -> onInterruption(true, "FOCUS_LOSS")
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> onInterruption(true, "FOCUS_LOSS_TRANSIENT")
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> Unit // ducking is not an interruption of a voice call
            AudioManager.AUDIOFOCUS_GAIN -> onInterruption(false, "FOCUS_GAIN")
        }
    }

    val modeName: String
        get() = when (audioManager.mode) {
            AudioManager.MODE_IN_COMMUNICATION -> "IN_COMMUNICATION"
            AudioManager.MODE_IN_CALL -> "IN_CALL"
            AudioManager.MODE_RINGTONE -> "RINGTONE"
            else -> "NORMAL"
        }

    @Synchronized
    fun start(speaker: Boolean) {
        if (started) return
        previousMode = audioManager.mode
        @Suppress("DEPRECATION")
        previousSpeaker = audioManager.isSpeakerphoneOn
        focusHeld = requestFocus()
        audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        started = true
        setSpeaker(speaker)
    }

    @Synchronized
    fun setSpeaker(on: Boolean): Boolean {
        speakerOn = on
        if (!started) return on
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (on) {
                val speaker = audioManager.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                if (speaker != null) audioManager.setCommunicationDevice(speaker)
            } else {
                audioManager.clearCommunicationDevice()
            }
        } else {
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = on
        }
        return on
    }

    @Synchronized
    fun stop() {
        if (!started) return
        started = false
        abandonFocus()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            audioManager.clearCommunicationDevice()
        } else {
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = previousSpeaker
        }
        audioManager.mode = previousMode
    }

    private fun requestFocus(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setOnAudioFocusChangeListener(focusListener)
                .build()
            focusRequest = req
            audioManager.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        } else {
            @Suppress("DEPRECATION")
            audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN) ==
                AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        }
    }

    private fun abandonFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            focusRequest = null
        } else {
            @Suppress("DEPRECATION")
            audioManager.abandonAudioFocus(focusListener)
        }
        focusHeld = false
    }
}
