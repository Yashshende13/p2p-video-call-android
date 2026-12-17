# Two-phone test plan (the assignment's section 8)

The assignment asks for these scenarios on **two physical Android phones**, with a screen recording. I could not do that here (no phones), so this is the exact
checklist to run and record. Everything that I could verify without two phones is in [TEST_REPORT.md](TEST_REPORT.md).

## Setup

1. Install `dist/p2p-call-release.apk` on both phones (`adb install -r dist/p2p-call-release.apk`, or send the file and allow "install unknown apps").
2. Put both phones on **the same Wi-Fi**, or turn on the hotspot of one phone and connect the other to it. Guest and public Wi-Fi with "client isolation" will not work.
3. Phone A = **Host**: open the app, tap **Be the host**, tap **Start server**. It shows the room ID and the addresses (for example `192.168.43.1:8765 (wlan1)`).
4. Phone B = **Client**: open the app, tap **Join as client**. Tap **Search for hosts** (NSD) or type the Host's IP, the port and the room ID under **Connect manually**.
5. Open the **Debug** panel on both screens to watch the counters (it is collapsed by default).
6. To avoid feedback keep the phones in different rooms, or use headphones.

**Recording.** Use each phone's screen recorder, or from a computer: `adb -s <serial> shell screenrecord --size 720x1600 /sdcard/host.mp4`
(limit 3 minutes per file), then `adb -s <serial> pull /sdcard/host.mp4`. Or `scrcpy -s <serial> --record host.mp4`. Record both phones side by side.

## Checklist

Mark each row. "Expected" is what the app is designed to do.

| # | Scenario (PDF section 8) | Steps | Expected | Result |
|---|---|---|---|---|
| 1 | Host starts the local server | A: Be the host, Start server | Status "Waiting for a client". Room ID (6 characters) and at least one `IP:port` shown. Debug: Server running yes, NSD registered yes, Foreground service yes | |
| 2 | Client discovers and connects | B: Search for hosts, tap the Host. Or type the address | Host appears within a few seconds (if the network allows multicast). Status becomes "Connected". Host shows the Client's name | |
| 2b | Wrong room ID | B: type a wrong room ID | Clear message about the room ID. No retry loop | |
| 3 | Client initiates a video call | B: tap **Call** | A shows the **Incoming video call** screen with Accept and Reject | |
| 4a | Host rejects | A: Reject | B: "The call was declined." Both go back to the connected state | |
| 4b | Host accepts | B: Call again. A: Accept (allow camera and microphone) | Both show the call screen within a few seconds | |
| 5 | Both devices receive live video and audio | Talk and move in front of the camera | Each phone shows the other's video full-screen and its own small preview. Each hears the other (use headphones) | |
| 6 | Camera switching | Tap **Flip camera** on each phone | Preview changes between front and back camera. Remote side keeps receiving video | |
| 7 | Microphone mute / unmute | Tap **Mute**, speak, tap **Unmute** | The other person stops hearing, then hears again. Button label changes | |
| 8 | Camera enable / disable | Tap **Stop video**, then **Start video** | Other side shows "Camera off", then video again. Preview shows "Camera off" placeholder | |
| 9 | Either device can terminate | End once from A, then call again and end from B | The other side shows "The other person ended the call." Both return to the connected state. Debug counters return to 0 | |
| 10 | Network disconnects during a call | During a call, turn Wi-Fi off on B (or stop the hotspot) for 10 s | Both show **Reconnecting**. B shows retry countdown | |
| 11 | Network reconnects | Turn Wi-Fi on again within about 30 s | The session resumes (Host log shows "resumed"), media returns, the call goes back to **active** without a new call. If the outage lasts longer than 30 s the call ends with "network connection was lost" and the app is usable again | |
| 12 | App to background and foreground | During a call press Home on B, wait 10 s, come back | While in the background the other side shows "Camera paused" but **audio continues** (a foreground notification is shown). After returning, video resumes | |
| 13 | Permissions denied, then granted again | Install fresh. On A tap Accept and **Deny** camera and microphone | A: "Microphone access is required" with Try again. After allowing it in Settings (or the next prompt), Try again continues. With **only the camera denied** the call goes ahead audio-only | |
| 14 | Resources released after ending the call | After ending a call open Debug on both phones | Peer connections 0, Video capturers 0, Video sources 0, Audio sources 0, Local tracks 0, Renderers (screen dependent), Audio focus no, Foreground service no on the Client / yes only while hosting | |
| 15 | Host stops server during a call | A: stop the app's server (end call first, or force-close) | B shows that the host stopped and does **not** keep reconnecting | |
| 16 | Audio interruption | During a call, call the phone from another number (or start a video in another app) | The microphone is muted and **Audio interrupted** is shown. When it ends the microphone is back | |

## Reading the Debug panel

| Counter | Meaning | After a call |
|---|---|---|
| Peer connections, Video capturers, Video sources, Audio sources, Local video/audio tracks, Remote video tracks | Native WebRTC objects alive | 0 |
| Renderers | On-screen video views that are initialised | 0 on screens without video |
| JS event listeners | Native event subscriptions (one per event name, about 12) | Unchanged. It must not grow when screens are opened and closed |
| Socket open, Server running | Signaling state | |
| Foreground service, Audio focus, Audio mode | Android resources held | Service: yes only while hosting. Focus: no. Mode: NORMAL |
| NSD registered / discovering, Multicast lock, Network callback | Discovery and network monitoring | |
