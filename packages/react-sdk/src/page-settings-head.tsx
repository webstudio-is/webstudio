import { useEffect, useState, type ReactNode } from "react";

// Multiple page settings can share a selector, e.g. a list of og:image tags.
const defaults = new WeakSet<Element>();
export const markPageSetting = (element: Element | null) => {
  if (element) {
    defaults.add(element);
  }
};

export const PageSettingsHead = ({
  selector,
  children,
}: {
  selector: string;
  children: ReactNode;
}) => {
  const [visible, setVisible] = useState(typeof window === "undefined");

  // Recheck after each render: navigation can change Head Slot independently
  // of the page setting. Leave server tags alone until hydration finishes.
  useEffect(() => {
    let overridden = false;
    for (const tag of document.head.querySelectorAll(selector)) {
      if (defaults.has(tag)) {
        continue;
      }
      if (Object.keys(tag).some((key) => key.startsWith("__react"))) {
        overridden = true;
      } else {
        tag.remove();
      }
    }
    setVisible(!overridden);
  }, [selector, children]);

  return visible ? children : null;
};
