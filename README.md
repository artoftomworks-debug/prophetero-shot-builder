# Prophetero Shot Builder

![Prophetero Shot Builder](assets/github-cover.png)
**Windows public beta · 0.1.0-beta.1**

A local image-to-video companion for ComfyUI. Compare two takes or continue a single shot. Keep the clips you like and assemble them into an MP4 on the same screen.

## Start

1. Install Node.js 22+ and extract the complete Windows ZIP to a writable folder.
2. Start your local ComfyUI. Install the selected profile's dependencies from [DEPENDENCIES.md](DEPENDENCIES.md). The optional Companion Workflows archive provides the related ArtofTomworks custom-node helpers and example graphs.
3. Double-click `START_SHOT_BUILDER.cmd`. The console closes after startup; Companion continues in the background. For a visible diagnostic console, run `START_SHOT_BUILDER.cmd --diagnostic`.
4. In **ComfyUI and recipe**, use your running engine address (default `http://127.0.0.1:8188`). Enter the full path to its existing **output** folder and choose **Save folder**.
5. Drop in a starting image, describe your shot and prepare two trials. Start with one short, low-resolution take.
6. Use **Stop Companion** in settings to stop the background app. ComfyUI is a separate process.

The ComfyUI output folder enables Windows file actions and the editing tools. Preferences and recent recipes are stored locally under `%LOCALAPPDATA%/Prophetero-Alkototars`. The app serves its UI on loopback. Translation and suggestions use a local Ollama model if enabled.

## What this beta covers

- Starting-image preservation controls, H3/LTX recipes, live sampling previews where supported, and recoverable local workspaces.
- Continue from a chosen frame, compare a nearby sharper frame, or carry a short audio excerpt over a cut.
- Review clips, save notes, trim adjoining clips, join them, and fade audio or video at export.
- Windows x64 is the release target. Automatic tests and FFmpeg fixture checks are reported separately from actual model renders. See [VALIDATION_EN.md](VALIDATION_EN.md). A complete GPU render on a clean independent installation has not been verified for this beta.

[Hungarian guide](OLVASD_EL.md) · [License](LICENSE.txt) · [Third-party notices](THIRD_PARTY.md)
