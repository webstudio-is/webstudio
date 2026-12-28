export const isSwiftShader = () => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const debug = gl?.getExtension("WEBGL_debug_renderer_info");
  const renderer = debug && gl?.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return typeof renderer === "string" && renderer.includes("SwiftShader");
};
