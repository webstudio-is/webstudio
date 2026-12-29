import {
  defaultReactSdkContext,
  ReactSdkContext,
} from "@webstudio-is/react-sdk/runtime";
import { Lottie } from "./lottie";

export default {
  title: "Lottie",
  component: Lottie,
  decorators: [
    (Story: () => React.ReactNode) => (
      <ReactSdkContext.Provider
        value={{ ...defaultReactSdkContext, renderer: "canvas" }}
      >
        <Story />
      </ReactSdkContext.Provider>
    ),
  ],
};

export const Empty = {};
export const Invalid = { args: { src: "data:application/json,%7B%7D" } };
