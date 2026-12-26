declare module "lottie-web/build/player/lottie_light_canvas" {
  type ContextAnimation = Omit<
    import("lottie-web").AnimationConfigWithData<"canvas">,
    "container" | "rendererSettings"
  > & {
    rendererSettings: import("lottie-web").CanvasRendererConfig & {
      context: CanvasRenderingContext2D;
    };
  };
  const player: {
    loadAnimation(config: ContextAnimation): import("lottie-web").AnimationItem;
  };
  export default player;
}
