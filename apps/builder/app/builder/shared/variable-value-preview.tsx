import { useEffect, useMemo, useState } from "react";
import {
  LanguageDescription,
  type LanguageSupport,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Grid } from "@webstudio-is/design-system";
import { EditorContent, foldGutterExtension } from "~/shared/code-editor-base";

const jsonLanguageDescription = LanguageDescription.matchLanguageName(
  languages,
  "json",
  false
);
let cachedJsonLanguageSupport: LanguageSupport | undefined;

export const formatJsonValue = (value: unknown): string => {
  try {
    if (value === undefined) {
      return "";
    }
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return "";
  }
};

export const ValuePreviewFrame = ({ value }: { value: unknown }) => {
  const [jsonLanguage, setJsonLanguage] = useState<LanguageSupport | undefined>(
    cachedJsonLanguageSupport
  );

  useEffect(() => {
    if (
      cachedJsonLanguageSupport !== undefined ||
      jsonLanguageDescription === null
    ) {
      return;
    }
    let canceled = false;
    void jsonLanguageDescription.load().then(
      (support) => {
        cachedJsonLanguageSupport = support;
        if (canceled === false) {
          setJsonLanguage(support);
        }
      },
      () => {
        // Keep plain-text mode if JSON language support fails to load.
      }
    );
    return () => {
      canceled = true;
    };
  }, []);

  const extensions = useMemo(
    () =>
      jsonLanguage !== undefined
        ? [jsonLanguage, foldGutterExtension]
        : [foldGutterExtension],
    [jsonLanguage]
  );

  return (
    <Grid
      align="stretch"
      css={{
        height: "100%",
        overflow: "hidden",
        boxSizing: "content-box",
        position: "relative",
        gridTemplateRows: "minmax(0, 1fr)",
      }}
    >
      <EditorContent
        readOnly
        chromeless
        extensions={extensions}
        value={formatJsonValue(value)}
        onChange={() => {}}
        onChangeComplete={() => {}}
      />
    </Grid>
  );
};
