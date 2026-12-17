# Emulator demo video (NOT the required two-phone recording)

`P2P-Video-Call-DEMO-on-emulators.mp4` (about 2 MB, 2.5 minutes, small enough to send by email) is a captioned screen recording of **two instances of this app on two Android
emulators** that share a virtual Wi-Fi network. Host on the left, Client on the right. The video says "EMULATOR DEMO" on screen the whole time.

It shows, in order: Host starts the server (room ID and address) -> Client finds the Host automatically with NSD -> connect -> call -> Host **rejects** -> call again and **accept** ->
live video both ways -> flip camera, stop / start video, mute -> **Wi-Fi switched off on the Client mid-call (Reconnecting)** -> Wi-Fi on, the call recovers by itself -> end call ->
Debug panel with every native resource back at 0.

It is **not** a recording on two physical phones, which is what the assignment asks for. The emulator cameras are virtual scenes and no sound is captured.
How to record the real two-phone run: `docs/TEST_PLAN.md`.
