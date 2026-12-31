import type { ReactNode, RefObject } from "react";
import {
  DialogTitle,
  Flex,
  Box,
  SplitView,
  theme,
} from "@webstudio-is/design-system";

export const VariableEditorLayout = ({
  formRef,
  onSubmit,
  disabled,
  commonFields,
  trailingFields,
  fields,
  preview,
  title,
  titleActions,
}: {
  formRef: RefObject<HTMLFormElement>;
  onSubmit: (formData: FormData) => void;
  disabled: boolean;
  commonFields: ReactNode;
  trailingFields?: ReactNode;
  fields: ReactNode;
  preview: ReactNode;
  title: string;
  titleActions: ReactNode;
}) => (
  <>
    <SplitView
      defaultSize={{ value: 320, unit: "px" }}
      minimumStartSize={240}
      minimumEndSize={240}
      separatorLabel="Resize variable configuration"
      start={
        <Box css={{ overflow: "hidden auto", minHeight: 0 }}>
          <form
            ref={formRef}
            noValidate={true}
            style={{ display: "contents" }}
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit(new FormData(event.currentTarget));
            }}
          >
            {/* Enter submits the editor through this default submit button. */}
            <button type="submit" hidden />
            <fieldset style={{ display: "contents" }} disabled={disabled}>
              <Flex
                direction="column"
                css={{
                  overflow: "hidden",
                  paddingBlock: theme.panel.paddingBlock,
                  gap: theme.spacing[7],
                }}
              >
                {commonFields}
                {fields}
                {trailingFields}
              </Flex>
            </fieldset>
          </form>
        </Box>
      }
      end={preview}
    />
    <DialogTitle maximizable suffix={titleActions}>
      {title}
    </DialogTitle>
  </>
);
