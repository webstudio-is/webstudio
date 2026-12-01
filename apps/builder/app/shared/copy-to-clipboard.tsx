import { Tooltip } from "@webstudio-is/design-system";
import { useState } from "react";

export const copyTextToClipboard = async (text: string): Promise<boolean> => {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.clipboard?.writeText !== "function"
  ) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

export const CopyToClipboard = ({
  text,
  copyText = "Copy to clipboard",
  copiedText = "Copied",
  openOnFocus = false,
  children,
}: {
  text: string;
  copyText?: React.ReactNode;
  copiedText?: React.ReactNode;
  openOnFocus?: boolean;
  children: React.ReactNode;
}) => {
  const [isCopied, setIsCopied] = useState(false);

  return (
    <div
      style={{ display: "contents" }}
      onClick={(event) => {
        event.preventDefault();
        void copyTextToClipboard(text).then((copied) => {
          if (copied) {
            setIsCopied(true);
          }
        });
      }}
    >
      <Tooltip
        disableHoverableContent
        variant="wrapped"
        openOnFocus={openOnFocus}
        content={isCopied ? copiedText : copyText}
        open={isCopied === true ? true : undefined}
        onOpenChange={(isOpen) => {
          if (isOpen === false) {
            setIsCopied(false);
          }
        }}
      >
        {children}
      </Tooltip>
    </div>
  );
};
