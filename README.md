# Vega Editor for Windows

Record your screen, trim clips, place zooms and highlights, and export an MP4. The editor uses a Rust desktop shell, WebView2, Node.js and FFmpeg. Codex and Blender are optional integrations.

## Export location

Choose **Export → Save to → Change…** to select a folder in Windows. The editor remembers the folder for subsequent MP4 exports, including automatic exports. **Reset** returns to `%LOCALAPPDATA%\Vega Editor\Exports`. If a removable drive is unavailable, choose another folder. **Open folder** in the confirmation opens the destination.

The installed app stores its library in `%LOCALAPPDATA%\Vega Editor\library`. The portable build keeps its existing `library` beside the executable. Installing the app leaves previous projects and exports where they are. The speech workflow keeps its entire package under the default Exports directory. Set `VEGA_DATA` to an absolute directory for a separate test library and export folder.

## Building from source

Use Windows x64 with WebView2, Node.js 22, FFmpeg and FFprobe on PATH, .NET 10 SDK, Rust stable with the Windows GNU toolchain, MinGW windres and PowerShell 7. In the project root, run

```powershell
npm ci
dotnet publish capture/Capture.csproj -c Release -o bin
dotnet publish shell/VegaDesktop.csproj -c Release -r win-x64 --self-contained false -o desktop
pwsh -File tools/build-vision.ps1
pwsh -File tools/build-rust.ps1
Copy-Item native/Vega.exe, native/WebView2Loader.dll .
.\Vega.exe
```

For a local smoke test, install Microsoft Edge, set `$env:VEGA_NATIVE_TEST='1'` and run `node tools/test-export-folder.mjs`. This creates synthetic video and exercises two real exports without accessing an existing project or calling a model.

The optional speech and face analysis tools use 64-bit Python 3.11. Install faster-whisper, opencv-python-headless and numpy into `.runtime/py` with pip's `--target`, run `python tools/get-model.py`, and place the [YuNet 2023 face detector](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) at `.runtime/yunet.onnx`. Run `npm ci --prefix .runtime/hyperframes --ignore-scripts` for the motion graphics dependencies.

To package a full local build, use Inno Setup 6, install the analysis dependencies above and run `pwsh -File tools/build-installer.ps1 -ISCC 'C:\path\to\ISCC.exe'`. The script expects a Gyan FFmpeg distribution with LICENSE in its parent folder, .NET Desktop Runtime 10, and a network connection on the first build. The resulting installer is in `dist`. Review redistribution terms for each third-party runtime and model before publishing binaries.

## Portable build

Open **Vega.exe** from this folder. The Rust desktop app uses WebView2 and its own loopback service. Keep WebView2Loader.dll, server.mjs, the modules and the supporting folders next to it. Use the three glass controls on the right for minimize, maximize and close. Ctrl +, Ctrl − and Ctrl 0 control interface size.

## First launch

Use **← Projects** by the project name or press **Alt+Left** to return to your library. The timeline is saved automatically. Press **F1** or **?** in the editor to search the shortcuts.

Choose a video type, editing method and recording defaults. Preview the light, dark or system theme before selecting **Finish setup**. **Skip setup** retains the current settings. Vega opens Projects on subsequent launches. To revisit the setup, choose **Run setup again** in the Projects settings menu or the editor's Settings tab.

Local editing is the default for a new installation. To work manually, disable **Auto edit on import**. With Codex and automatic editing enabled, each new recording or video import may use a request. **Check sign-in** only reads the Codex account status. You can adjust the model, reasoning effort and optional sharing before saving.

In Projects, open the … menu to rename, duplicate, archive or delete. Delete project asks for confirmation and moves the project folder to the Windows Recycle Bin. Its original import and separate exports stay in place. A Vega recording may exist only in the project. Archive it to hide it without deleting anything.

Open Assets for animated backgrounds, motion graphics, effects and music. Import your own images with Photos. See [AUDIO.md](AUDIO.md) for credits.

## Start from scratch

Choose **From scratch** in Projects. Set the duration and canvas shape, then describe an edit in Astra or choose **Open blank editor**. To work on an existing video, open **Astra** in the toolbar. Choose **Original video** under **Start from** to rebuild from the recording. Drag the grip above the text to resize the message. Double-click it to reset. Shift+Enter starts a new line. Enter sends.

## Ask Astra about a video

Select an audio clip and use **Auto captions** for local word-by-word subtitles. You can also attach a voice line in chat and say “Add this voice line and pop out captions like in Shorts.” The words follow the voice clip as you move it. Turn on **Share transcript** to include speech text from attachments in a model request.

Use **Beat sync** on a music clip to measure the pulse and place splits and punch-ins without shortening the video. Gold ticks mark beats. Vega analyzes up to the first 15 minutes of a track on your PC. Astra can use the measured tempo, energy, frequency balance and beat times. Raw audio stays local. Drag either edge of a teal sound effect to trim it.

Open **Astra** and pause the preview on the object you mean. Try “Highlight the text I typed and zoom in on it, then zoom in on the AI answer.” After an edit, **Typing**, **Answer** and **Zoom** jump to the places that changed. **Undo last edit** restores the previous version.

- **See video** starts on in chat. When you send a model request, Vega selects up to 48 frames across the edit, a larger view at the playhead and, when available, close-ups of detected text. Codex receives these images, timestamps and text regions. Text details can include source pixels outside the current zoom. Turn this off before sending if the recording contains private information. **Share transcript** is separate and starts off. The source video and audio files stay on your PC.
- **Attach** opens one file picker for all formats. Drag files or paste them into the chat. Choose up to six audio files, six photos, one overlay video and six other files at once. Send audio alone or click **Add audio to timeline** for local insertion at the playhead. Add a message to ask Astra to place or replace a track. Codex receives its filename, duration and waveform levels. Readable text files share up to 24,000 characters each. For **File info only** entries, only the name, type and size are shared.
- **Web** enables web search and music imports. Astra understands follow-ups like “from the internet” after you ask for music. It can use public HTTPS track pages, direct downloads and alternative sources if a download fails. Paste a direct audio file link for a local import, or ask “Add some music from the internet” for a quick CC0 lookup without a Codex request. The limit is 48 MB and 15 minutes. Login-only files and streaming players are unsupported. Check usage terms for tracks from external sites.
- Open the gauge beside **Web** to choose a reasoning level for chat. The list reflects the selected Astra model and your account. The choice is saved separately from **Auto edit** and **Review video**. Check the request count beside **Send**.

For short recordings Vega measures changes locally at up to 60 fps. Longer recordings use the motion analysis from import. Selected frames can miss a brief event. Pause on it and give a timestamp for better results. Text detection uses the Windows OCR languages installed on this PC. Run `pwsh -File tools/build-vision.ps1` to rebuild the helper from the local package cache.

## Import photos

- In Projects choose **Import video or photos**, drop images or paste a screenshot with Ctrl+V. Photos alone create a local project with three seconds per photo. The first picture determines landscape, square or portrait framing. For a different duration or shape, use **From scratch**, attach your photos and click **Insert locally**.
- In a video, choose **Photos** above the timeline, paste at the playhead, or drop photos at a specific time. Drag a clip or its ends to move or trim it. Select **Fit photo**, **Fill frame** or **Inset** in Media. Drag a photo in the viewer to move it or use any of its four corners to resize it proportionally. Vega saves on release. Ctrl+Z undoes an edit.
- In Astra choose **Attach**, drop images or paste. Click a thumbnail to view or reorder it. Refer to photos by number, for example “Put photo 2 in the top right for the first three seconds.” **Insert locally** places images without sending a message. **Send** uses one Codex request and shares the current photos, recent conversation and edit settings along with any enabled video or transcript context. Sending just photos asks for feedback. Clear chat removes the local conversation. Placed photos remain in the project.

You can choose up to six photos at a time, up to 32 MB each, in JPEG, PNG, WebP, AVIF or BMP format. A project holds 30 source images. Vega resizes and re-encodes images for editing. Transparent images use PNG. Original files stay in place.

## Text and Shorts

For one word at a time, open **Captions → Pop-up**. Vega can transcribe speech on your computer or use an SRT or VTT in original recording time. Timed words follow the current cuts. For subtitles imported as complete phrases, individual word timings are estimated from the text. Change size, position and color under **Caption style**. The SRT button saves timed text without styling.

Choose **Shorts → Gaming → Pop-up** for a vertical cut. To keep the original format when recording, choose **Record → After recording → Pop-up captions**. Both use white mixed-case words with a dark outline by default. An explicit Pop-up command in chat runs locally.

Press **Z**, choose a point in the preview and adjust the magnification with the wheel. Press **Enter** to confirm or **Esc** to cancel.

To add a song, use **Audio**, press **Ctrl+Shift+I**, or drop it on the timeline. Each audio clip gets a waveform and can be moved and trimmed independently.

In **Audio → Sound effects**, **Remove all** clears the visible teal clips. Blue music clips and recorded audio stay in place. **Add a sound to clicks** controls automatic clicks separately. Use **Ctrl+Z** to undo. In Astra, “Remove Cinematic impact”, “Remove the sound effect at 8.65 s” and “Delete the teal clips and keep the music” run locally. “Remove all sound effects” also switches off generated clicks. If several sounds share a name, include a time or say “all”.

Press **T** or click **Text**. Choose a style, type the title and drag it into place in the viewer. Click **Add to timeline** to keep it. Use the title track to trim or move it. For later changes, select the title and click **Save changes**.

Open **Shorts** and choose a style to see it on your footage. The gallery uses sample lettering. Optional labels stay empty until you add them. Compare styles with the arrows. Click a clip in the filmstrip to jump to it. **Keep my current cuts** retains your timing. **No template** gives a plain vertical edit. **Apply to timeline** saves a version first. Preview and cancel run locally.

## Make an edit

1. Pick Auto, Gaming, Tutorial, Talking head, Shorts or Original. Auto uses motion, audio levels and recorded mouse events to choose a preset.
2. Drop one video into the window or use Import. Auto edit on import is enabled initially. Enable Auto export MP4 to save directly in the selected folder.
3. To guide the edit, select Codex and describe your goal in English or Russian. Click Generate edit to rerun on the current source. Regeneration can change cuts, scenes and zooms. Photo placements and text layers keep their source times, so they are visible only if the new cut includes those times. Original resets the edit. Ctrl+Z restores the previous version during this session.
4. Use the timeline to scrub. S splits a clip. Select a clip or zoom and press Delete to remove it. Space plays or pauses. The arrow keys step through frames. Click Zoom to add a focus move. Select a purple zoom block and click the preview to set its focus.
5. Choose Export for H.264 MP4 at 720p or 1080p, 30 or 60 fps. Vertical and square crops are in Style. Speed and speaker controls below the viewer only change preview playback. Use Audio to set the exported volume.

## Speech edit

Open a talking-head recording and choose **Auto edit → Speech edit**. You can also choose **Speech edit** under **After recording**. Add any music with Audio first. Pasting the full talking-head brief containing `edl_spans.json` and HyperFrames into the project chat opens the same controls. Vega reads the settings and never runs commands from a brief.

1. Choose the language, pace, captions and accent. **Analyze takes** measures speech in 10 ms windows and uses local faster-whisper word times. An imported subtitle track can provide the initial transcript. **Ask Astra to compare takes** is optional and shares text, settings, notes and timings via Codex.
2. Listen to each original take using its timestamp. Correct the selections, panel titles and anchor words. **Approve takes & text** saves a version and applies the cut to the timeline. Use **Review takes** to revisit the selections.
3. Choose **Preview** to generate the full HyperFrames composition, mix the audio and check the result. The canvas is a quick layout preview. The video in **Review preview** shows the actual rendering. Listen to flagged excerpts before approval. **Export** reuses the most recent preview if the edit is unchanged.
4. **Approve & save master** saves the verified preview as `Exports/Speech-…/out/master.mp4`. The same folder contains a self-contained HyperFrames project, transcripts, a cut list, cues, checks and EDIT.md. Returning to the editor leaves the preview available. A new preview gets its own folder.

The speech workflow uses the local Node.js and FFmpeg runtimes, the Vega speech model, Edge or Chrome, and the packages in `.runtime/hyperframes`. To restore the pinned HyperFrames packages use `npm ci --prefix .runtime/hyperframes --ignore-scripts --no-audit --no-fund`. The speech gate is tuned for a clear single speaker. Background sound and very quiet speech can confuse take detection, so always review the selected phrases.

## Capture

Select a display, a window or a region. Switch windows during the countdown. F9 marks a highlight. F8 stops recording. F10 pauses. Use borderless windowed mode for games. Protected content and some exclusive full-screen games may appear black. Hardware encoding uses Media Foundation. Try 30 fps if frames drop. Screen, click, cursor and audio data are captured only during a recording. If the default audio device fails, turn that input off and retry.

**Motion blur** switches zoom, pan and cursor blur together without losing their slider settings. Open **Motion** to adjust the three amounts. **Clean** removes automatic click zooms, screen padding, rounded corners, cursor smoothing, tilt and click highlights. It keeps manual zooms, the current pointer visibility, captions and audio. New Shorts start in Clean with blur off. Compare options in the Short preview before applying. Template-specific timing and punch-ins are separate from click zooms.

Cursor smoothing, click effects and click-driven zoom require a Vega recording. An embedded cursor cannot be edited separately. Gaming mode hides Vega's cursor and uses activity peaks and F9 markers. Talking head can use local speech transcription. Review the cuts before publishing.

## Codex and Blender

For a round webcam layer attach a video to Astra and choose **Use as webcam**. The camera clip is muted and stored locally. Adjust its position, size and outline in Media. A simple circular camera request with an explicit local video path can also be resolved on this PC. Astra can design reusable visual effects with shapes, text, masks and keyframes. Find them in **Media → Effects**. Effects use Vega's supported drawing operations and have no shell access.

For smooth pointer motion, choose **Record → After recording → Screen demo**, then **Cursor → Smooth · editable**. **Windows · in video** bakes the pointer into the recording. **Screen demo** can also be applied through Auto edit or a short chat request. Missing motion data in an older recording cannot be reconstructed.

Local editing runs on this computer. If Codex is selected, Vega invokes the installed Codex CLI in an ephemeral read-only session with the prompt, source duration, timing, motion levels, audio levels, markers and click coordinates. Include 12 frames also supplies a contact sheet, which can contain sensitive screen content. The full video and audio are not attached. The Codex choice and prompt persist for future imports. Use Local to turn this off. Codex requires a signed-in account, network access and available usage. A failed request falls back to a local edit with a notice.

Review video is available beside Generate edit and in Export. It shows a frame and request count before you send anything. Codex receives labeled samples of the edited timeline, timing, levels and the optional text you select. It does not hear your recording or inspect every frame. Ratings are editorial judgments. You can preview eligible fixes, save a version and undo. YouTube retention review also accepts a screenshot or CSV without Google setup.

Blender creates an editable scene around the first six seconds of the current edit. Orbit, Layers and Studio offer different sets. Keep screen.mp4 alongside Vega.blend. The first frame renders by default. Enable Render animation to MP4 for a full 720p, 30 fps 3D insert in its own export subfolder. This can take a long time on CPU. Import the resulting clip separately to edit it.

## Storage and dependencies

Projects are saved inside library. Source files selected through Import stay untouched. Import creates a working copy and can require over twice the file size in free space. Exports are separate. Close Vega before moving the full folder to a larger drive. Keep free space for the working copy, audio, render cache and exports.

This build uses the installed Node.js 22, FFmpeg and FFprobe on PATH, .NET 10 Desktop runtime, Edge, the installed Codex app and Blender 5.3 from Steam. Override VEGA_BLENDER or VEGA_CODEX with the full executable path if needed. Dependencies include NAudio, Lucide, Sora and @napi-rs/canvas. Rust handles the desktop, library, file serving and imports. Capture.exe handles Windows recording. The Node.js worker handles the shared compositor, recording workflow, Blender, local analysis helpers and integrations. Rebuild the native app with pwsh -File tools/build-rust.ps1 -Offline. Use node tools/test-final-ui.mjs for the isolated desktop UI smoke test. It uses a temporary project copy and a simulated model response.

