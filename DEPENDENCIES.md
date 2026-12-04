# Dependencies and exact model files

The Windows app is provided as source and needs [Node.js 22+](https://nodejs.org/). For rendering, install a recent [ComfyUI for Windows](https://docs.comfy.org/installation/comfyui_portable_windows) with native H3 and LTX 2.5 support. Install [KJNodes](https://github.com/kijai/ComfyUI-KJNodes) and [rgthree](https://github.com/rgthree/rgthree-comfy) in the same engine, plus the matching ArtofTomworks helper from the Companion Workflows archive. Restart ComfyUI after changing nodes.

Paths below are relative to the engine's `models` directory. Configured shared model folders work if their entries appear under the exact names expected by the app. **The app and Companion archives contain no model weights.** Download from the original publishers and follow their terms.

| Profile | Folder | Exact filename and source |
| --- | --- | --- |
| H3 | `diffusion_models` | [DasiwaMinimaxH3_dasiwaHybridV4Turbo_3281858.safetensors](https://civitai.com/models/2877206?modelVersionId=3281858) |
| H3 | `text_encoders` | [qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/blob/main/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors) |
| H3 | `vae` | [minimax_h3_video_vae_int8_convrot.safetensors and minimax_h3_audio_vae_fp32.safetensors](https://huggingface.co/Comfy-Org/MiniMax-H3/tree/main/vae) |
| H3 | `vae_approx` | [taeh3.safetensors](https://huggingface.co/Kijai/MiniMax-H3-TAE/tree/main/vae_approx) |
| LTX 2.5 | `diffusion_models` | [ltx25FP8Comfyui_v10.safetensors](https://civitai.com/models/2851722?modelVersionId=3220416) |
| LTX 2.5 | `text_encoders` | [gemma412bWithProjLtx25_v10.safetensors](https://civitai.com/models/2860946?modelVersionId=3231769) |
| LTX 2.5 | `vae` | [ltx-2.5-video-vae-bf16.safetensors and ltx-2.5-audio-vae-bf16.safetensors](https://huggingface.co/Lightricks/LTX-2.5/tree/main/vae) |
| LTX 2.5 | `vae` | [taeltx2_3.safetensors](https://huggingface.co/Kijai/tae_tiny_video_autoencoders) as exposed by VAELoaderKJ |
| LTX 2.5 | `latent_upscale_models` | [ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors](https://huggingface.co/Lightricks/LTX-2.5/tree/main/latent_upscale_models) |

The version IDs for the Civitai-hosted profiles identify the intended files. Availability or direct download may depend on the publisher and account. Use the exact files rather than renaming another quantization.

- **FFmpeg** with H.264 (libx264) and AAC is required for joining, cut previews and audio carryover. Put [FFmpeg](https://ffmpeg.org/download.html) on PATH or set `PROPHETERO_FFMPEG` to the full executable path. The app can also locate an existing bundled imageio-ffmpeg in common Windows ComfyUI layouts.
- **Ollama** is optional. Start [Ollama](https://ollama.com/) and install a local model for translations and directing suggestions.
- Clipboard, editing and planning features do not install nodes, download model weights or start ComfyUI for you. The run card reports missing nodes/models for its selected profile.
