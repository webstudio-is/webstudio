---
description: Create animated visual effects with presets or custom shaders.
---

# 🌈 Shader

Use **Shader** to draw a moving gradient, add a texture or distort an image. Start with a preset or supply a fragment shader, a small program that calculates the color of each pixel.

## Try a preset

1. Add **Shader** from **Media**. Set its size and give it a background in the Style Panel. Visitors see the background while the shader loads or if their device can’t run it.
2. Open **Shader** in Settings. Hover over a preset to preview it, then select it to keep it. Try **Gem Smoke**.
3. Open **Parameters**. Drag left or right across a number field to adjust it, or type a value. Use the up and down arrow keys for one step or hold Shift for ten steps.
4. Under **Colors**, select a color to edit it. For presets with an adjustable palette, add, remove or drag colors to reorder them. Each color keeps its bindings when you move it.

<figure><picture><source srcset="../../.gitbook/assets/shader-parameters-dark.jpg" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/shader-parameters-light.jpg" alt="The Parameters panel for Liquid Metal shows color, image, contour, distortion, and other controls." width="240"></picture></figure>

Set **Speed** to `0` to hold a still image. For a preset that uses time, set **Frame** to `1500` to see the effect at 1.5 seconds. Set **Speed** to `1` for normal playback. Image effects also let you choose a source image in **Parameters**.

## Animate a parameter

1. Place Shader inside an [Animation Group](animation-group.md) and add a named animation to the group.
2. For **Gem Smoke**, open **Parameters** and bind **Inner glow** to `0.2 + animationGroupOuter.Fade.progress * 0.6`. At 50% progress, the glow reaches 50%.
3. Set **Speed** to `0` if you want only the bound parameters to change.

## Load a custom shader

Choose **File** to select a `.frag` file from Assets or paste its URL under **Source**. Choose **Inline** to paste code into **Fragment**. Switching between these options keeps your file selection and pasted code.

Save fragment shaders as UTF-8 text up to 1 MiB. The browser loads the file when the component comes into view and stops waiting after 10 seconds. Use an HTTP or HTTPS URL without an embedded username or password. The host must allow cross-origin requests from the Builder and your published site.

After the shader compiles, open **Parameters** to edit the active numbers, switches and images the preview detects.

### Prepare the code

Ask for a single WebGL2 fragment shader in GLSL ES 3.00. Start with `#version 300 es`, declare float precision and an `out vec4` color, and include `void main()`. If your tool exports a `mainImage` function, ask the assistant to adapt it and replace any tool-specific inputs. Paste only the shader code, without Markdown fences or JavaScript.

Use `gl_FragCoord.xy / u_resolution` for coordinates from 0 to 1. Declare the built-in inputs you need in the code. Leave them out of **Parameters**.

| Input | Type | Value |
| --- | --- | --- |
| `u_resolution` | `vec2` | Width and height in pixels |
| `u_time` | `float` | Elapsed time in seconds, adjusted by speed |
| `u_pixelRatio` | `float` | Render scale |

If the code fails to compile, check the message on the canvas. Edit pasted code in Settings or select a corrected file under **Source**.

## Connect a timeline

To control time on scroll, set **Speed** to `0` and bind **Frame** to `animationGroupOuter.Fade.progress * 3000` to move through the first three seconds. **Frame** uses milliseconds. The shader clock stops when visitors prefer reduced motion.

Keep essential information in text outside the shader. For continuous motion, give visitors a way to pause it by binding **Speed** to a variable and setting it to zero.

## Related

- [Animations](../foundations/animations.md)
- [Animation Group](animation-group.md)
- [Breakpoints](../foundations/breakpoints.md)
