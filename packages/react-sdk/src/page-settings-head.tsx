import { useEffect, useState } from "react";

// Multiple page settings can share a property, e.g. a list of og:image tags.
const defaults = new WeakSet<Element>();
const markDefault = (tag: Element | null) => {
  if (tag) {
    defaults.add(tag);
  }
};

export type MetaTag = { name?: string; property?: string; content: string };

type HeadTag =
  | { tag: "title"; children: string }
  | { tag: "link"; rel: "canonical"; href: string }
  | ({ tag: "meta" } & MetaTag);

export const PageSettingsHead = (props: HeadTag) => {
  const [visible, setVisible] = useState(typeof window === "undefined");

  // A new route can add or remove a Head Slot override even if the default stays the same.
  useEffect(() => {
    let overridden = false;
    const selector = props.tag === "link" ? 'link[rel="canonical"]' : props.tag;
    for (const tag of document.head.querySelectorAll(selector)) {
      if (defaults.has(tag)) {
        continue;
      }
      if (props.tag === "meta") {
        const key = props.name ? "name" : "property";
        if (tag.getAttribute(key) !== props[key]) {
          continue;
        }
      }
      // Replace server markup after hydration, but keep React's Head Slot tags.
      if (Object.keys(tag).some((key) => key.startsWith("__react"))) {
        overridden = true;
      } else {
        tag.remove();
      }
    }
    setVisible(!overridden);
  }, [props]);

  const { tag: Tag, ...attributes } = props;
  return visible ? <Tag ref={markDefault} {...attributes} /> : null;
};
