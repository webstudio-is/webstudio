import { useState } from "react";
import {
  Box,
  Button,
  Checkbox,
  CheckboxAndLabel,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Flex,
  InputField,
  Label,
  PanelContent,
  ScrollAreaNative,
  Text,
  css,
  cssVar,
  theme,
} from "@webstudio-is/design-system";
import type { StyleSource, StyleSourceToken } from "@webstudio-is/sdk";
import { DeleteStyleSourceDialog } from "~/builder/shared/style-source-actions";
import { STYLE_MANAGER_COPY } from "./style-manager-copy";
import {
  clearStyleManagerTokenStyles,
  createStyleManagerToken,
  deleteStyleSource,
  renameStyleSource,
  setStyleSourceLocked,
  updateStyleManagerGroup,
  updateStyleManagerTheme,
} from "./style-manager-actions";
import type { StyleManagerTokenEntry } from "./style-manager-state";
import {
  toggleTokenGroupMembership,
  type StyleManagerGroupRecord,
  type StyleManagerThemeRecord,
} from "./theme-and-group-rules";
import { TokenStyleBlockEditor } from "./style-value-control-map";

const itemCardStyle = css({
  borderRadius: theme.borderRadius[4],
  border: `1px solid ${cssVar("--border-default")}`,
  backgroundColor: cssVar("--background-primary"),
  padding: theme.spacing[4],
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing[3],
  minWidth: 0,
  variants: {
    selected: {
      true: {
        borderColor: cssVar("--border-focus"),
      },
    },
  },
});

const assignBoxStyle = css({
  borderRadius: theme.borderRadius[4],
  border: `1px solid ${cssVar("--border-default")}`,
  backgroundColor: cssVar("--background-primary"),
  padding: theme.spacing[4],
  display: "flex",
  flexDirection: "column",
  gap: theme.spacing[3],
  minWidth: 0,
});

const tokenHeaderButtonStyle = css({
  all: "unset",
  boxSizing: "border-box",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: theme.spacing[3],
  flexGrow: 1,
  minWidth: 0,
  borderRadius: theme.borderRadius[3],
  paddingBlock: theme.spacing[1],
  "&:focus-visible": {
    outline: `1px solid ${cssVar("--border-focus")}`,
    outlineOffset: "2px",
  },
});

const getTokenNameValidationText = (
  error: ReturnType<typeof createStyleManagerToken>["error"]
): string | undefined => {
  if (error === undefined) {
    return undefined;
  }
  return error.type === "duplicate"
    ? "A token with this name already exists"
    : "Token name cannot be empty";
};

export type TokensContentProps = {
  baseBreakpointId: string;
  allTokens: ReadonlyArray<StyleManagerTokenEntry>;
  filteredTokens: ReadonlyArray<StyleManagerTokenEntry>;
  groups: ReadonlyArray<StyleManagerGroupRecord>;
  themes: ReadonlyArray<StyleManagerThemeRecord>;
  groupsByTokenId: ReadonlyMap<StyleSource["id"], StyleManagerGroupRecord[]>;
  themesByTokenId: ReadonlyMap<StyleSource["id"], StyleManagerThemeRecord[]>;
  activeGroup?: StyleManagerGroupRecord;
  activeTheme?: StyleManagerThemeRecord;
  selectedTokenId: StyleSourceToken["id"] | undefined;
  onSelectToken: (tokenId: StyleSourceToken["id"] | undefined) => void;
  createTokenOpen: boolean;
  onCreateTokenOpenChange: (open: boolean) => void;
  embedded?: boolean;
};

export const TokensContent = ({
  baseBreakpointId,
  allTokens,
  filteredTokens,
  groups,
  themes,
  groupsByTokenId,
  themesByTokenId,
  activeGroup,
  activeTheme,
  selectedTokenId,
  onSelectToken,
  createTokenOpen,
  onCreateTokenOpenChange,
  embedded = false,
}: TokensContentProps) => {
  const [newTokenName, setNewTokenName] = useState("");
  const [newTokenError, setNewTokenError] = useState<string>();

  const [renamingToken, setRenamingToken] = useState<
    StyleManagerTokenEntry | undefined
  >();
  const [renameTokenName, setRenameTokenName] = useState("");
  const [renameTokenError, setRenameTokenError] = useState<string>();
  const [deletingToken, setDeletingToken] = useState<
    { id: StyleSource["id"]; name: string } | undefined
  >();

  const handleCreateToken = () => {
    const result = createStyleManagerToken({ name: newTokenName });
    if (result.error !== undefined) {
      setNewTokenError(getTokenNameValidationText(result.error));
      return;
    }
    if (activeGroup !== undefined && result.tokenId !== undefined) {
      updateStyleManagerGroup({
        groupId: activeGroup.id,
        tokenIds: [...activeGroup.tokenIds, result.tokenId],
      });
    }
    if (activeTheme !== undefined && result.tokenId !== undefined) {
      updateStyleManagerTheme({
        themeId: activeTheme.id,
        tokenIds: [...activeTheme.tokenIds, result.tokenId],
      });
    }
    onCreateTokenOpenChange(false);
    setNewTokenName("");
    setNewTokenError(undefined);
    if (result.tokenId !== undefined) {
      onSelectToken(result.tokenId);
    }
  };

  const handleRenameToken = () => {
    if (renamingToken === undefined) {
      return;
    }
    const error = renameStyleSource(renamingToken.id, renameTokenName);
    if (error !== undefined) {
      setRenameTokenError(getTokenNameValidationText(error));
      return;
    }
    setRenamingToken(undefined);
    setRenameTokenName("");
    setRenameTokenError(undefined);
  };

  const handleToggleTokenGroup = (
    tokenId: StyleSource["id"],
    group: StyleManagerGroupRecord
  ) => {
    const nextTokenIds = toggleTokenGroupMembership(group, tokenId);
    updateStyleManagerGroup({
      groupId: group.id,
      tokenIds: nextTokenIds,
    });
  };

  const handleToggleTokenTheme = (
    tokenId: StyleSource["id"],
    themeItem: StyleManagerThemeRecord
  ) => {
    const exists = themeItem.tokenIds.includes(tokenId);
    const nextTokenIds = exists
      ? themeItem.tokenIds.filter((id) => id !== tokenId)
      : [...themeItem.tokenIds, tokenId];
    updateStyleManagerTheme({
      themeId: themeItem.id,
      tokenIds: nextTokenIds,
    });
  };

  const listContent = (
    <Flex
      direction="column"
      gap="3"
      css={
        embedded
          ? undefined
          : {
              paddingInline: theme.panel.paddingInline,
              paddingTop: theme.spacing[4],
              paddingBottom: theme.spacing[6],
            }
      }
    >
      {filteredTokens.length === 0 ? (
        <Box css={{ paddingBlock: theme.spacing[4] }}>
          <Text color="subtle">{STYLE_MANAGER_COPY.empty.tokens}</Text>
        </Box>
      ) : (
        filteredTokens.map((token) => {
          const isSelected = selectedTokenId === token.id;
          const tokenGroups = groupsByTokenId.get(token.id) ?? [];
          const tokenThemes = themesByTokenId.get(token.id) ?? [];
          return (
            <div
              key={token.id}
              className={itemCardStyle({ selected: isSelected })}
            >
              <Flex align="center" justify="between" gap="2">
                <button
                  type="button"
                  className={tokenHeaderButtonStyle()}
                  aria-expanded={isSelected}
                  onClick={() =>
                    onSelectToken(isSelected ? undefined : token.id)
                  }
                >
                  <Flex
                    direction="column"
                    gap="1"
                    css={{ minWidth: 0, textAlign: "left" }}
                  >
                    <Flex align="center" gap="2" wrap="wrap">
                      <Text variant="titles" truncate>
                        {token.name}
                      </Text>
                      {token.locked && <Chip>Locked</Chip>}
                    </Flex>
                    <Text color="subtle">
                      {token.declarationCount}{" "}
                      {token.declarationCount === 1 ? "style" : "styles"}
                      {" · "}
                      {token.usageCount}{" "}
                      {token.usageCount === 1 ? "usage" : "usages"}
                    </Text>
                  </Flex>
                </button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      color="ghost"
                      css={{
                        flexShrink: 0,
                        minWidth: 24,
                        paddingInline: theme.spacing[2],
                      }}
                      aria-label={`${token.name} actions`}
                    >
                      ...
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() => {
                        setRenamingToken(token);
                        setRenameTokenName(token.name);
                        setRenameTokenError(undefined);
                      }}
                    >
                      {STYLE_MANAGER_COPY.actions.rename}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() =>
                        setStyleSourceLocked(token.id, !token.locked)
                      }
                    >
                      {token.locked
                        ? STYLE_MANAGER_COPY.actions.unlock
                        : STYLE_MANAGER_COPY.actions.lock}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => clearStyleManagerTokenStyles(token.id)}
                    >
                      {STYLE_MANAGER_COPY.actions.clearStyles}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      destructive
                      onSelect={() => {
                        setDeletingToken({ id: token.id, name: token.name });
                      }}
                    >
                      {STYLE_MANAGER_COPY.actions.delete}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </Flex>

              {(tokenGroups.length > 0 || tokenThemes.length > 0) && (
                <Flex gap="1" wrap="wrap">
                  {tokenGroups.map((group) => (
                    <Chip key={group.id}>{group.name}</Chip>
                  ))}
                  {tokenThemes.map((themeItem) => (
                    <Chip key={themeItem.id} color="purple">
                      {themeItem.name}
                    </Chip>
                  ))}
                </Flex>
              )}

              {isSelected && (
                <Flex
                  direction="column"
                  gap="3"
                  css={{
                    paddingTop: theme.spacing[2],
                    borderTop: `1px solid ${cssVar("--border-default")}`,
                  }}
                >
                  {groups.length > 0 && (
                    <Flex direction="column" gap="2">
                      <Text variant="labels" color="subtle">
                        {STYLE_MANAGER_COPY.groups.label}
                      </Text>
                      <Flex gap="3" wrap="wrap">
                        {groups.map((group) => {
                          const checked = group.tokenIds.includes(token.id);
                          const checkboxId = `token-group-${token.id}-${group.id}`;
                          return (
                            <CheckboxAndLabel key={group.id}>
                              <Checkbox
                                id={checkboxId}
                                checked={checked}
                                onCheckedChange={() =>
                                  handleToggleTokenGroup(token.id, group)
                                }
                              />
                              <Label htmlFor={checkboxId}>{group.name}</Label>
                            </CheckboxAndLabel>
                          );
                        })}
                      </Flex>
                    </Flex>
                  )}

                  {themes.length > 0 && (
                    <Flex direction="column" gap="2">
                      <Text variant="labels" color="subtle">
                        {STYLE_MANAGER_COPY.tabs.themes}
                      </Text>
                      <Flex gap="3" wrap="wrap">
                        {themes.map((themeItem) => {
                          const checked = themeItem.tokenIds.includes(token.id);
                          const checkboxId = `token-theme-${token.id}-${themeItem.id}`;
                          return (
                            <CheckboxAndLabel key={themeItem.id}>
                              <Checkbox
                                id={checkboxId}
                                checked={checked}
                                onCheckedChange={() =>
                                  handleToggleTokenTheme(token.id, themeItem)
                                }
                              />
                              <Label htmlFor={checkboxId}>
                                {themeItem.name}
                              </Label>
                            </CheckboxAndLabel>
                          );
                        })}
                      </Flex>
                    </Flex>
                  )}

                  <TokenStyleBlockEditor
                    tokenId={token.id}
                    breakpointId={baseBreakpointId}
                  />
                </Flex>
              )}
            </div>
          );
        })
      )}

      {/* Group membership checklist so users can assign/unassign any token (including into empty groups) */}
      {activeGroup !== undefined && allTokens.length > 0 && (
        <div className={assignBoxStyle()}>
          <Text variant="labels" color="subtle">
            {STYLE_MANAGER_COPY.themes.assignTokens}
          </Text>
          <Flex gap="3" wrap="wrap">
            {allTokens.map((token) => {
              const checked = activeGroup.tokenIds.includes(token.id);
              const checkboxId = `group-token-${activeGroup.id}-${token.id}`;
              return (
                <CheckboxAndLabel key={token.id}>
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    onCheckedChange={() =>
                      handleToggleTokenGroup(token.id, activeGroup)
                    }
                  />
                  <Label htmlFor={checkboxId}>{token.name}</Label>
                </CheckboxAndLabel>
              );
            })}
          </Flex>
        </div>
      )}

      {/* Theme membership checklist so users can assign/unassign any token (including into empty themes) */}
      {activeTheme !== undefined && allTokens.length > 0 && (
        <div className={assignBoxStyle()}>
          <Text variant="labels" color="subtle">
            {STYLE_MANAGER_COPY.themes.assignTokens}
          </Text>
          <Flex gap="3" wrap="wrap">
            {allTokens.map((token) => {
              const checked = activeTheme.tokenIds.includes(token.id);
              const checkboxId = `theme-token-${activeTheme.id}-${token.id}`;
              return (
                <CheckboxAndLabel key={token.id}>
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    onCheckedChange={() =>
                      handleToggleTokenTheme(token.id, activeTheme)
                    }
                  />
                  <Label htmlFor={checkboxId}>{token.name}</Label>
                </CheckboxAndLabel>
              );
            })}
          </Flex>
        </div>
      )}
    </Flex>
  );

  return (
    <>
      {embedded ? (
        listContent
      ) : (
        <ScrollAreaNative css={{ flexGrow: 1, minHeight: 0 }}>
          {listContent}
        </ScrollAreaNative>
      )}

      {/* Create token dialog */}
      <Dialog
        open={createTokenOpen}
        onOpenChange={(open) => {
          onCreateTokenOpenChange(open);
          if (open === false) {
            setNewTokenName("");
            setNewTokenError(undefined);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>{STYLE_MANAGER_COPY.create.token}</DialogTitle>
          <PanelContent as={Flex} direction="column" gap="2">
            <InputField
              autoFocus
              aria-label={STYLE_MANAGER_COPY.create.token}
              value={newTokenName}
              color={newTokenError ? "error" : undefined}
              onChange={(event) => {
                setNewTokenName(event.target.value);
                setNewTokenError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  handleCreateToken();
                }
              }}
            />
            {newTokenError && (
              <Text color="destructive" variant="monoBold">
                {newTokenError}
              </Text>
            )}
          </PanelContent>
          <DialogActions>
            <Button color="primary" onClick={handleCreateToken}>
              {STYLE_MANAGER_COPY.actions.create}
            </Button>
            <DialogClose>
              <Button color="ghost">{STYLE_MANAGER_COPY.actions.cancel}</Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>

      {/* Rename token dialog */}
      <Dialog
        open={renamingToken !== undefined}
        onOpenChange={(open) => {
          if (open === false) {
            setRenamingToken(undefined);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Rename token</DialogTitle>
          <PanelContent as={Flex} direction="column" gap="2">
            <InputField
              autoFocus
              aria-label="Rename token"
              value={renameTokenName}
              color={renameTokenError ? "error" : undefined}
              onChange={(event) => {
                setRenameTokenName(event.target.value);
                setRenameTokenError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  handleRenameToken();
                }
              }}
            />
            {renameTokenError && (
              <Text color="destructive" variant="monoBold">
                {renameTokenError}
              </Text>
            )}
          </PanelContent>
          <DialogActions>
            <Button color="primary" onClick={handleRenameToken}>
              {STYLE_MANAGER_COPY.actions.rename}
            </Button>
            <DialogClose>
              <Button color="ghost">{STYLE_MANAGER_COPY.actions.cancel}</Button>
            </DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>

      <DeleteStyleSourceDialog
        styleSource={deletingToken}
        onClose={() => setDeletingToken(undefined)}
        onConfirm={(tokenId) => {
          deleteStyleSource(tokenId);
          if (selectedTokenId === tokenId) {
            onSelectToken(undefined);
          }
        }}
      />
    </>
  );
};
