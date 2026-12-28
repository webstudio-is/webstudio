# Rive

Add **Rive** from the **Components** panel. In **Settings**, choose a `.riv` asset or paste its URL. Rive files can use embedded assets or assets hosted by Rive. Assets referenced elsewhere need to be embedded before upload.

<figure><picture><source srcset="../../.gitbook/assets/rive-settings-dark.png" media="(prefers-color-scheme: dark)"><img src="../../.gitbook/assets/rive-settings-light.png" alt="Rive settings show three model properties, the Main artboard, State Machine 1, and the Canvas renderer." width="240"></picture></figure>

Choose an **Artboard** and **State machine** from the file. **Fit** controls how the animation fills the component. Add **Alt** text when the animation conveys information. Leave **Show playback control** on so visitors can pause motion. Turn off **Autoplay** to start a standalone player paused.

Choose Canvas for a smaller download. If the animation does not look right, try WebGL2. WebGL2 requires browser support; GPU Canvas content is not supported. When the browser uses software graphics, WebGL2 can leave the first Rive player blank.

## Control Rive properties

Under **Model properties**, choose **Add property** and select a property from the file. Add more properties to control them independently. Set a **Value** or bind it to a variable. To follow an Animation Group, choose a **Group** and **Animation** for the property. For numbers and colors, set **Start** and **End** values.

For older Rive files, add number, boolean, or trigger inputs under State machine inputs. Each input can connect to an Animation Group.

Group playback follows the group’s breakpoint and reduced-motion settings. For standalone animations, turn off **Autoplay** or provide a still alternative when appropriate.

## Related

- [Assets](../foundations/assets.md)
- [Animations](../foundations/animations.md)
- [Breakpoints](../foundations/breakpoints.md)
