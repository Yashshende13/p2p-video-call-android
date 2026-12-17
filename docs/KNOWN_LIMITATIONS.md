# Known limitations and unresolved issues

Written honestly: some of these follow from the assignment's rules, some are things I did not get to, and some could not be tested here.

## By design (from the assignment's rules)

1. **Same local network only.** With no STUN or TURN server, only local "host" ICE candidates exist. Two phones on different networks, or behind
   different NATs, cannot connect. A Wi-Fi network with **client isolation / AP isolation** (common on guest and public Wi-Fi) blocks
   phone-to-phone traffic, so the call fails with "NO_ROUTE". Use the same private Wi-Fi or one phone's hotspot.
2. **One Client per Host, one call at a time.** A second Client gets `ROOM_FULL`. The PDF describes exactly two devices.
3. **Android only.** The iOS project was removed from the template.

## Discovery

4. **NSD (mDNS) can be blocked.** Some routers, hotspots and corporate networks drop multicast. The manual form (IP, port, room ID) always works.
   The Host screen shows every address it has, with the interface name, so the right one can be picked (for a hotspot it is usually `wlan1` / `ap0`).
5. **IPv4 only.** Discovery and addresses use IPv4.
6. NSD discovery was tested **between two app instances on two emulators** with a shared virtual Wi-Fi (found in about 3 s), not between two phones on a real router.

## Lifecycle

7. **The Client's idle connection is not kept alive in the background.** The foreground service runs on the Host (while the server is up) and on both
   phones during a call. A Client that is only connected, not in a call, and goes to the background for a long time can be frozen by Android; it then
   reconnects by itself when it comes back (the reconnect logic is the same as for a network drop).
8. **Background video is paused, not continued.** On purpose (privacy, and Android's background camera rules). Audio continues.
9. **Starting a foreground service needs the app to be visible** on Android 12 and newer. The service is started when the server starts, when a call is
   started and when a call is accepted, always from the visible app. If Android refuses, the call still works while the app is visible (the failure is logged).
10. **Notification permission is optional.** If it is denied, the foreground service still runs but its notification is hidden.
11. **Audio interruption** is handled through audio focus (another app, a phone call ringing). The microphone is muted while focus is lost and restored
    afterwards. Phone-call detection through the telephony stack is not used (it needs a more sensitive permission). Bluetooth headset routing is not handled specially.
12. **A screen rotation is locked** (portrait) to keep the camera and renderer lifecycle simple.

## Media

13. **Video quality is fixed** at 640x480 at 30 fps, with WebRTC's own bandwidth adaptation. There is no manual quality setting.
14. **Echo:** the phones use the hardware echo canceller and noise suppressor when the device has one. Two phones in the same room will still feed back
    through the speakers. Use headphones or two rooms for the demonstration.

## Testing limits (what was not done here)

15. **No test on two physical phones**, and so **no screen recording of a two-phone call**. I tested two app instances on two emulators with a shared virtual Wi-Fi (including
    NSD, a real Wi-Fi outage and recovery) and an emulator recording is in `dist/emulator-demo/`, but the PDF's section 8 asks for two physical devices. The checklist is
    in TEST_PLAN.md. See TEST_REPORT.md for exactly what was and was not verified.
16. **Audio was verified by frames received, not by listening.** The emulators were headless.
17. **The release APK is signed with the debug key** (as the React Native template does), so it is for testing only, not for a store.
18. **The debug APK is large** (all CPU architectures). The release APK includes only `arm64-v8a` and `armeabi-v7a`, which covers all current phones.
19. New Architecture (Fabric/TurboModules) is switched off. The native module and view use the classic bridge.
