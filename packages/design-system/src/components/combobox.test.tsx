import { parseFragment, type DefaultTreeAdapterTypes as Html } from "parse5";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Combobox } from "./combobox";
import { Label } from "./label";

const collectElements = (
  node: Html.DocumentFragment | Html.ChildNode,
  elements: Html.Element[] = []
): Html.Element[] => {
  if ("tagName" in node) {
    elements.push(node);
  }
  if ("childNodes" in node) {
    for (const child of node.childNodes) {
      collectElements(child, elements);
    }
  }
  return elements;
};

const getAttr = (element: Html.Element | undefined, name: string) =>
  element?.attrs.find((attr) => attr.name === name)?.value;

describe("Combobox", () => {
  test("preserves inputId on the rendered input and matches Label htmlFor when id is omitted", () => {
    const elements = collectElements(
      parseFragment(
        renderToStaticMarkup(
          <>
            <Label htmlFor="bound-font">Bound font</Label>
            <Combobox<string>
              inputId="bound-font"
              value="Inter"
              getItems={() => ["Inter", "Roboto"]}
              itemToString={(item) => item ?? ""}
            />
          </>
        )
      )
    );

    const label = elements.find((element) => element.tagName === "label");
    const input = elements.find((element) => element.tagName === "input");

    expect(getAttr(label, "for")).toBe("bound-font");
    expect(getAttr(input, "id")).toBe("bound-font");
  });

  test("maps explicit id to the input, forwards aria-label, and does not duplicate id", () => {
    const elements = collectElements(
      parseFragment(
        renderToStaticMarkup(
          <>
            <Label htmlFor="explicit-font">Font family</Label>
            <Combobox<string>
              id="explicit-font"
              aria-label="Font family"
              value="Inter"
              getItems={() => ["Inter", "Roboto"]}
              itemToString={(item) => item ?? ""}
            />
          </>
        )
      )
    );

    const label = elements.find((element) => element.tagName === "label");
    const input = elements.find((element) => element.tagName === "input");
    const matchingIds = elements.filter(
      (element) => getAttr(element, "id") === "explicit-font"
    );

    expect(getAttr(label, "for")).toBe("explicit-font");
    expect(getAttr(input, "id")).toBe("explicit-font");
    expect(getAttr(input, "aria-label")).toBe("Font family");
    expect(matchingIds).toHaveLength(1);
  });

  test("prefers explicit inputId over id and keeps Downshift generated id when neither is passed", () => {
    const withBothElements = collectElements(
      parseFragment(
        renderToStaticMarkup(
          <Combobox<string>
            id="combo-base"
            inputId="override-font"
            value="Inter"
            getItems={() => ["Inter", "Roboto"]}
            itemToString={(item) => item ?? ""}
          />
        )
      )
    );
    const withNeitherElements = collectElements(
      parseFragment(
        renderToStaticMarkup(
          <Combobox<string>
            value="Roboto"
            getItems={() => ["Inter", "Roboto"]}
            itemToString={(item) => item ?? ""}
          />
        )
      )
    );

    const withBothInput = withBothElements.find(
      (element) => element.tagName === "input"
    );
    const withNeitherInput = withNeitherElements.find(
      (element) => element.tagName === "input"
    );

    expect(getAttr(withBothInput, "id")).toBe("override-font");
    expect(getAttr(withNeitherInput, "id")).toMatch(/^downshift-\d+-input$/);
  });
});
