# Shader

Use **Shader** for decorative effects such as a moving background. Paste a fragment shader from a graphics tool or ask an AI assistant to write one. A fragment shader is a small program that calculates the color of each pixel.

1. Add **Shader** from **Media**. Set its size and give it a background in the Style Panel. Visitors see the background while the shader loads or if their device can’t run it.
2. Choose a shader under **Shader**. Hover over an option to preview it, then select it to keep it. Open **Parameters** to adjust inputs with the controls. Image-based shaders also let you select an image.
3. Choose **File** to select a `.frag` file from Assets or paste its URL under **Source**. Choose **Inline** to paste code into **Fragment**. Switching between these options keeps your file selection and pasted code.
4. Set **Speed** to `0` for a still frame or `1` for normal speed.

Save fragment shaders as UTF-8 text up to 1 MiB. The browser loads the file when the component comes into view and stops waiting after 10 seconds. External URLs must allow cross-origin requests from the Builder and your published site.

Parameters shows the preset’s editable defaults. For File and Inline, the preview can also find active numbers, switches and images.

## Prepare the code

Ask for a single WebGL2 fragment shader in GLSL ES 3.00. Start with `#version 300 es`, declare float precision and an `out vec4` color, and include `void main()`. If your tool exports a `mainImage` function, ask the assistant to adapt it and replace any tool-specific inputs. Paste only the shader code, without Markdown fences or JavaScript.

Use `gl_FragCoord.xy / u_resolution` for coordinates from 0 to 1. Declare the built-in inputs you need in the code. Leave them out of **Parameters**.

| Input | Type | Value |
| --- | --- | --- |
| `u_resolution` | `vec2` | Width and height in pixels |
| `u_time` | `float` | Elapsed time in seconds, adjusted by speed |
| `u_pixelRatio` | `float` | Render scale |

If the code fails to compile, check the message on the canvas. Edit pasted code in Settings or select a corrected file under **Source**.

## Connect a timeline

1. Place Shader in an [Animation Group](animation-group.md). Choose **Group** and **Animation** in Settings.
2. Turn on **Timeline**. In **Parameter**, enter the name of a `float` used by the shader, such as `amount`.
3. Set **Start value** and **End value**. With `20` and `80`, the value is `50` halfway through. The timeline controls that input and holds `u_time` at zero so scrolling back restores the same effect.

With **Timeline** off, the shader clock runs while the group animation is active. Standalone shaders stay still when visitors prefer reduced motion. Connected shaders follow the group’s motion settings. The shader restarts when it reenters the viewport.

Keep essential information in text outside the shader. For continuous motion, give visitors a way to pause it by binding **Speed** to a variable and setting it to zero.

## Related

- [Animations](../foundations/animations.md)
- [Animation Group](animation-group.md)
- [Breakpoints](../foundations/breakpoints.md)
