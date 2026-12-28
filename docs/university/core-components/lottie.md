# Lottie

Add **Lottie** from the **Components** panel. In **Settings**, upload a JSON or `.lottie` file or paste its URL. If the file contains several animations, choose one under **Animation**.

<figure><picture><source srcset="../../.gitbook/assets/lottie-settings-dark.jpg" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/lottie-settings-light.jpg" alt="Lottie settings show a .lottie source, StateMachine1, no configured inputs, and the Full player." width="240"></picture></figure>

**Player** defaults to **Auto**, which selects a player based on the animation. The Player description reports the selection and, when available, the compatibility reason. If the animation doesn’t look right, try **Full** or **Lightweight**.

**Autoplay** and **Loop** are on by default. **Speed** `1` plays at normal speed. Use **Direction** to play in reverse, **Fit** to resize the animation, and **Start frame** and **End frame** to play part of it.

Choose a state machine to use interactions saved in a .lottie file. Use Auto or Full and leave Autoplay on. An Animation Group, a frame range, or reverse playback takes priority. Add alt text to describe what the control does.

Text slots can use a fixed value or a variable. Removing the setting restores the original text.

To control playback with an Animation Group, set **Group** to **Nearest** or choose a group above the player. Choose an animation by name. Turn **Timeline** on to scrub through frames, or off to play while the animation is active and pause outside it. A player inside a Slot can only use groups inside that Slot.

Add alt text if the animation conveys information. For an uploaded file, **Alt** uses the asset’s description by default. You can override it for this Lottie. Standalone Lottie animations keep playing when visitors prefer reduced motion. Connected players follow the group’s reduced motion settings. Provide a still alternative when needed.

## Related

- [Assets](../foundations/assets.md)
- [Breakpoints](../foundations/breakpoints.md)
- [Animations](../foundations/animations.md)
