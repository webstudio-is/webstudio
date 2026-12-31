---
description: Add interactive Rive animations and control their properties.
---

# 🪄 Rive

Add **Rive** from the **Components** panel. In **Settings**, choose a `.riv` asset or paste its URL. If you host the file elsewhere, the host must allow cross-origin requests from the Builder and your published site. Rive files can use embedded assets or assets hosted by Rive. Assets referenced elsewhere need to be embedded before upload.

<figure><picture><source srcset="../../.gitbook/assets/rive-settings-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/rive-settings-light.png" alt="Rive settings show three model properties, the Main artboard, State Machine 1, and the Canvas renderer." width="240"></picture></figure>

Choose an **Artboard** and **State machine** from the file. **Fit** controls how the animation fills the component. **Alignment** positions it inside the available space. Add **Alt** text when the animation conveys information. Leave **Show playback control** on so visitors can pause motion. Turn off **Autoplay** to start a standalone player paused.

Choose Canvas for a smaller download. If the animation does not look right, try WebGL2. WebGL2 requires browser support; GPU Canvas content is not supported. When the browser uses software graphics, WebGL2 can leave the first Rive player blank.

## Control Rive properties

Place Rive inside an [Animation Group](animation-group.md#bind-a-property-to-an-animation). Under **Model properties**, bind each value separately. For older files, use **State machine inputs**.

For a meter that expects 0 to 100, bind its number to `animationGroupOuter.Fade.progress * 100`. For a switch or trigger, use `animationGroupOuter.Fade.progress >= 0.5`. A trigger fires each time the expression changes to `true`.

The state machine controls playback. To let visitors start the animation themselves, turn off **Autoplay** and leave **Show playback control** on.

## Related

- [Assets](../foundations/assets.md)
- [Animations](../foundations/animations.md)
- [Breakpoints](../foundations/breakpoints.md)
