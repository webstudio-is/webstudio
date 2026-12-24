// Artificial delay for loading the component for debugging purposes

import { use, useState } from "react";

const wait = () => new Promise((resolve) => setTimeout(resolve, 1000));

export const DebugDelayLoader = () => {
  const [waitLocal] = useState(wait);
  use(waitLocal);
  return undefined;
};
