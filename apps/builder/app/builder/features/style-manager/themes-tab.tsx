import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTitle,
  Flex,
  InputField,
  Label,
  PanelBanner,
  PanelContent,
  Radio,
  RadioAndLabel,
  RadioGroup,
  Text,
} from "@webstudio-is/design-system";
import type { StyleManagerThemeDeletionImpact } from "@webstudio-is/project-build/runtime";
import { STYLE_MANAGER_COPY } from "./style-manager-copy";
import type { StyleManagerTokenEntry } from "./style-manager-state";
import type {
  StyleManagerGroupRecord,
  StyleManagerThemeRecord,
} from "./theme-and-group-rules";

export type GroupDialogState =
  | { mode: "create" }
  | { mode: "rename"; group: StyleManagerGroupRecord }
  | undefined;

export type ThemeDialogState =
  | { mode: "create" }
  | { mode: "rename"; theme: StyleManagerThemeRecord }
  | undefined;

export type StyleManagerOrgDialogsProps = {
  tokens: ReadonlyArray<StyleManagerTokenEntry>;
  groupDialog: GroupDialogState;
  groupNameInput: string;
  groupNameError: string | undefined;
  onGroupNameChange: (value: string) => void;
  onGroupDialogClose: () => void;
  onSubmitGroupDialog: () => void;
  themeDialog: ThemeDialogState;
  themeNameInput: string;
  themeNameError: string | undefined;
  onThemeNameChange: (value: string) => void;
  onThemeDialogClose: () => void;
  onSubmitThemeDialog: () => void;
  deletingImpact: StyleManagerThemeDeletionImpact | undefined;
  deleteTokensMode: "keep" | "delete";
  onDeleteTokensModeChange: (mode: "keep" | "delete") => void;
  onDeleteThemeClose: () => void;
  onConfirmDeleteTheme: () => void;
};

export const StyleManagerOrgDialogs = ({
  tokens,
  groupDialog,
  groupNameInput,
  groupNameError,
  onGroupNameChange,
  onGroupDialogClose,
  onSubmitGroupDialog,
  themeDialog,
  themeNameInput,
  themeNameError,
  onThemeNameChange,
  onThemeDialogClose,
  onSubmitThemeDialog,
  deletingImpact,
  deleteTokensMode,
  onDeleteTokensModeChange,
  onDeleteThemeClose,
  onConfirmDeleteTheme,
}: StyleManagerOrgDialogsProps) => {
  const tokenById = new Map(tokens.map((token) => [token.id, token]));

  return (
    <>
      {/* Create / Rename group dialog */}
      <Dialog
        open={groupDialog !== undefined}
        onOpenChange={(open) => {
          if (open === false) {
            onGroupDialogClose();
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            {groupDialog?.mode === "rename"
              ? STYLE_MANAGER_COPY.groups.renameTitle
              : STYLE_MANAGER_COPY.create.group}
          </DialogTitle>
          <PanelContent as={Flex} direction="column" gap="2">
            <InputField
              autoFocus
              aria-label={
                groupDialog?.mode === "rename"
                  ? STYLE_MANAGER_COPY.groups.renameTitle
                  : STYLE_MANAGER_COPY.create.group
              }
              value={groupNameInput}
              color={groupNameError ? "error" : undefined}
              onChange={(event) => onGroupNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  onSubmitGroupDialog();
                }
              }}
            />
            {groupNameError && (
              <Text color="destructive" variant="monoBold">
                {groupNameError}
              </Text>
            )}
          </PanelContent>
          <DialogActions>
            <Button color="primary" onClick={onSubmitGroupDialog}>
              {groupDialog?.mode === "rename"
                ? STYLE_MANAGER_COPY.actions.rename
                : STYLE_MANAGER_COPY.actions.create}
            </Button>
            <DialogClose>
              <Button color="ghost">{STYLE_MANAGER_COPY.actions.cancel}</Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>

      {/* Create / Rename theme dialog */}
      <Dialog
        open={themeDialog !== undefined}
        onOpenChange={(open) => {
          if (open === false) {
            onThemeDialogClose();
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            {themeDialog?.mode === "rename"
              ? STYLE_MANAGER_COPY.themes.renameTitle
              : STYLE_MANAGER_COPY.themes.createTitle}
          </DialogTitle>
          <PanelContent as={Flex} direction="column" gap="2">
            <InputField
              autoFocus
              aria-label={
                themeDialog?.mode === "rename"
                  ? STYLE_MANAGER_COPY.themes.renameTitle
                  : STYLE_MANAGER_COPY.themes.createTitle
              }
              value={themeNameInput}
              color={themeNameError ? "error" : undefined}
              onChange={(event) => onThemeNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  onSubmitThemeDialog();
                }
              }}
            />
            {themeNameError && (
              <Text color="destructive" variant="monoBold">
                {themeNameError}
              </Text>
            )}
          </PanelContent>
          <DialogActions>
            <Button color="primary" onClick={onSubmitThemeDialog}>
              {themeDialog?.mode === "rename"
                ? STYLE_MANAGER_COPY.themes.rename
                : STYLE_MANAGER_COPY.themes.createConfirm}
            </Button>
            <DialogClose>
              <Button color="ghost">{STYLE_MANAGER_COPY.actions.cancel}</Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>

      {/* Theme deletion dialog with keep/delete choice + shared-token impact */}
      <Dialog
        open={deletingImpact !== undefined}
        onOpenChange={(open) => {
          if (open === false) {
            onDeleteThemeClose();
          }
        }}
      >
        <DialogContent width={400}>
          <DialogTitle>
            {STYLE_MANAGER_COPY.themes.deleteDialog.title}
          </DialogTitle>
          {deletingImpact !== undefined && (
            <PanelContent as={Flex} direction="column" gap="3">
              <Text>
                {STYLE_MANAGER_COPY.themes.deleteDialog.body(
                  deletingImpact.themeName
                )}
              </Text>

              {deletingImpact.tokenIds.length > 0 && (
                <RadioGroup
                  value={deleteTokensMode}
                  onValueChange={(value) =>
                    onDeleteTokensModeChange(
                      value === "delete" ? "delete" : "keep"
                    )
                  }
                >
                  <Flex direction="column" gap="2">
                    <RadioAndLabel>
                      <Radio id="sm-delete-theme-keep" value="keep" />
                      <Label htmlFor="sm-delete-theme-keep">
                        {STYLE_MANAGER_COPY.themes.deleteDialog.keepTokens}
                      </Label>
                    </RadioAndLabel>
                    <RadioAndLabel>
                      <Radio id="sm-delete-theme-delete" value="delete" />
                      <Label htmlFor="sm-delete-theme-delete">
                        {STYLE_MANAGER_COPY.themes.deleteDialog.deleteTokens} (
                        {deletingImpact.tokenIds.length})
                      </Label>
                    </RadioAndLabel>
                  </Flex>
                </RadioGroup>
              )}

              {deleteTokensMode === "delete" &&
                deletingImpact.sharedTokens.length > 0 && (
                  <PanelBanner variant="warning">
                    <Flex direction="column" gap="2">
                      <Text variant="titles">
                        {STYLE_MANAGER_COPY.themes.deleteDialog.sharedHeading}
                      </Text>
                      <Text>
                        {STYLE_MANAGER_COPY.themes.deleteDialog.sharedWarning}
                      </Text>
                      <Flex direction="column" gap="1">
                        {deletingImpact.sharedTokens.map((shared) => {
                          const tokenName =
                            tokenById.get(shared.tokenId)?.name ??
                            shared.tokenId;
                          const usageCount =
                            deletingImpact.instanceUsageCountByTokenId.get(
                              shared.tokenId
                            ) ?? 0;
                          return (
                            <Text key={shared.tokenId} variant="mono">
                              {`${tokenName} (${shared.otherThemeNames.join(", ")}${
                                usageCount > 0 ? ` · ${usageCount}` : ""
                              })`}
                            </Text>
                          );
                        })}
                      </Flex>
                    </Flex>
                  </PanelBanner>
                )}
            </PanelContent>
          )}
          <DialogActions>
            <Button
              autoFocus
              color="destructive"
              onClick={onConfirmDeleteTheme}
            >
              {STYLE_MANAGER_COPY.themes.deleteDialog.confirm}
            </Button>
            <DialogClose>
              <Button color="ghost">
                {STYLE_MANAGER_COPY.themes.deleteDialog.cancel}
              </Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>
    </>
  );
};
