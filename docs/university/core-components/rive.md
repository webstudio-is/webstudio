# Rive

Add **Rive** from the **Components** panel. In **Settings**, choose a `.riv` asset or paste its URL. Rive files can use embedded assets or assets hosted by Rive. Assets referenced elsewhere need to be embedded before upload.

Choose an **Artboard** and **State machine** from the file. **Fit** controls how the animation fills the component. Add **Alt** text when the animation conveys information. Leave **Show playback control** on so visitors can pause motion. Turn off **Autoplay** to start a standalone player paused.

## Set a number

Select a **Number** exposed by the artboard’s View Model. Enter a fixed **Value**, or bind it to a Webstudio variable. The player supports one selected number, including a number inside a nested View Model. Older files with state machine inputs still play independently.

## Connect an Animation Group

1. Place the player inside an Animation Group. Set **Group** to **Nearest** or select an ancestor group, then choose its **Animation**.
2. Turn on **Timeline** and select a **Number**. Enter the **Start value** and **End value** in the units the file author intended.
3. Preview the page. A range of 20 to 80 produces 50 halfway through the timeline. Scrolling back lowers the number. The state machine controls how the artwork responds.

<figure><picture><source srcset="../../.gitbook/assets/rive-settings-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/rive-settings-light.png" alt="Rive settings for motion.riv show the Cards group, the Fade animation, and Timeline enabled. The selected number num runs from 20 to 80 on artboard-1." width="256"></picture></figure>

A connected timeline takes over the selected number. Turn **Timeline** off to use **Value** and let the group play or pause the animation. Group playback follows the group’s breakpoint and reduced-motion settings. For standalone animations, turn off **Autoplay** or provide a still alternative when appropriate.

If you replace the file or change its artboard, check the selected state machine and number. Choose a new name if the previous selection is missing.

## Related

- [Assets](../foundations/assets.md)
- [Animations](../foundations/animations.md)
- [Breakpoints](../foundations/breakpoints.md)
