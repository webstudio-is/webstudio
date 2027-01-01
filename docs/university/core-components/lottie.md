---
description: Play and control Lottie animations from JSON or .lottie files.
---

# 🎞️ Lottie

Add **Lottie** from the **Components** panel. In **Settings**, upload a JSON or `.lottie` file or paste its URL. If you host the file elsewhere, the host must allow cross-origin requests from the Builder and your published site. If the file contains several animations, choose one under **Animation**.

<figure><picture><source srcset="../../.gitbook/assets/lottie-progress-dark.jpg" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/lottie-progress-light.jpg" alt="Lottie settings show a .lottie source, a bound Progress value, playback options, and the Full player." width="240"></picture></figure>

**Player** defaults to **Auto**, which selects a player based on the animation. The Player description reports the selection and, when available, the compatibility reason. If the animation doesn’t look right, try **Full** or **Lightweight**.

**Autoplay** and **Loop** are on by default. **Speed** `1` plays at normal speed. Use **Direction** to play in reverse, **Fit** to resize the animation, and **Start frame** and **End frame** to play part of it.

## Use interactions and change values

Choose a **State machine** to run interactions saved in a `.lottie` file. Use **Auto** or **Full**, leave **Progress** unset, use forward playback and leave both frame fields empty. Test interactions in Preview. Bind inputs and slots independently. Use **Animation** to choose a clip.

With the **Full** player, the file can expose two kinds of settings.

- **Inputs** change how a state machine responds. Choose a number, text, switch or event from the selected machine.
- **Slots** replace text, numbers or colors in the artwork. For example, bind a text slot to a variable. Remove the setting to restore the original text.

## Control playback on scroll

Place Lottie inside an [Animation Group](animation-group.md#bind-a-property-to-an-animation). Name the group **Animation Group Outer** and its animation **Fade**. A player inside a Slot can only use groups inside that Slot.

- Bind **Progress** to `animationGroupOuter.Fade.progress` to move through the selected frame range.
- To play while a scroll or view animation is in range, set its **Fill mode** to **None**, leave the player’s **Progress** unset, and bind **Paused** to `animationGroupOuter.Fade.currentIteration == null`. For a duration animation, bind **Paused** to `animationGroupOuter.Fade.playState !== "running"`.

## Accessibility

Add alt text if the animation conveys information. For an uploaded file, **Alt** uses the asset’s description by default. You can override it for this Lottie.

If the state machine responds to clicks, describe the action in **Alt**, such as “Switch to dark mode”. Visitors can focus the animation as a button and press Enter or Space to activate it. Without a label, screen readers may announce the state machine’s ID.

Standalone Lottie animations keep playing when visitors prefer reduced motion. Connected players follow the group’s reduced motion settings. Provide a still alternative when needed.

## Related

- [Animation Group](animation-group.md)
- [Assets](../foundations/assets.md)
- [Breakpoints](../foundations/breakpoints.md)
- [Animations](../foundations/animations.md)
