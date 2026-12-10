// An addon's saved variables (saved/<Addon>.lua, written at each reload), in a drawer from the right, three tabs:
//   File          read, copied, edited (saved, then the game reloads: the client reads saved variables only as it
//                 loads), or reset (the file deleted and the game reloaded, as if the addon had never run; asks first)
//   Snapshots     the values in the game kept under a label, to go back to (the game reloads with them)
//   From the game the addon's files in the game's WTF folder (the account's, each character's): taken in over the
//                 values now, to start from a real character's or an older version's settings
import {
  ArrowDownToSquare,
  ArrowRotateRight,
  ArrowUturnCcwLeft,
  Camera,
  Database,
  FloppyDisk,
  Pencil,
  TrashBin,
} from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Chip,
  Drawer,
  Input,
  ScrollShadow,
  Skeleton,
  Tabs,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CopyButton, EmptyState } from "../../components/bits.tsx";
import { formatBytes } from "../../components/format.ts";
import { requestWholeScene } from "../../shell/screen.ts";
import { api } from "../../sim/api.ts";
import { useTask } from "../../sim/hooks.ts";
import type { CatalogAddon, SavedChange, SavedFile, SavedSnapshot, SavedSource } from "../../sim/types.ts";

type Props = { addon: CatalogAddon | null; onClose: () => void; onReset: () => void };

const formatWhen = (iso: string): string => new Date(iso).toLocaleString();

export const SavedDrawer = ({ addon, onClose, onReset }: Props) => {
  const [file, setFile] = useState<SavedFile | null>(null);
  const [tab, setTab] = useState("file");
  const [isConfirming, setConfirming] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<SavedSnapshot[]>([]);
  const [label, setLabel] = useState("");
  const [sources, setSources] = useState<SavedSource[] | null>(null);
  const name = addon?.name ?? null;
  const nameRef = useRef(name);
  nameRef.current = name;

  // (an answer for an addon no longer shown is dropped: switching quickly must not show the one before)
  const read = useCallback(async (): Promise<void> => {
    if (!name) return;
    setFile(null);
    try {
      const [answer, kept, found] = await Promise.all([
        api.saved(name),
        api.savedSnapshots(name),
        api.savedSources(name),
      ]);
      if (nameRef.current !== name) return;
      setFile(answer);
      setSnapshots(kept);
      setSources(found);
    } catch (error) {
      if (nameRef.current !== name) return;
      setFile({ addon: name, text: null });
      toast.danger(`Could not read ${name}'s saved variables`, { description: String(error) });
    }
  }, [name]);
  useEffect(() => {
    setDraft(null);
    setSources(null);
    void read();
  }, [read]);

  /** A change made: the game restarted with it, or the text refused */
  const settle = async (answer: SavedChange, message: string): Promise<boolean> => {
    if (answer.problem) {
      toast.danger("Not saved", { description: answer.problem });
      return false;
    }
    requestWholeScene();
    toast.success(message, { description: "The game reloaded with them" });
    onReset();
    await read();
    return true;
  };

  const reset = useTask(async () => {
    if (!name) return null;
    const answer = await api.savedReset(name);
    requestWholeScene();
    toast.success(`${name} starts afresh`, { description: "Its saved variables are gone; the game reloaded" });
    onReset();
    await read();
    return answer;
  });
  const save = useTask(async () => {
    if (!name || draft === null) return null;
    if (await settle(await api.savedWrite(name, draft), "Saved variables changed")) setDraft(null);
    return true;
  });
  const snapshot = useTask(async () => {
    if (!name) return null;
    const answer = await api.savedSnapshot(name, label);
    if (answer.problem) toast.danger("Nothing kept", { description: answer.problem });
    else {
      setSnapshots(answer.snapshots ?? []);
      setLabel("");
      toast.success("Snapshot kept", { description: "The values in the game now" });
    }
    return true;
  });
  const restore = useTask(async (id: string) => {
    if (!name) return null;
    return settle(await api.savedRestore(name, id), "Snapshot restored");
  });
  const take = useTask(async (path: string) => {
    if (!name) return null;
    return settle(await api.savedImport(name, path), "Taken from the game");
  });

  const lines = file?.text ? file.text.split("\n").length : 0;
  const isEditing = draft !== null;

  return (
    <>
      <Drawer.Backdrop isOpen={addon !== null} onOpenChange={(open) => !open && onClose()}>
        <Drawer.Content placement="right">
          <Drawer.Dialog className="flex h-full w-[min(680px,92vw)] max-w-none flex-col">
            <Drawer.CloseTrigger />
            <Drawer.Header className="flex flex-col gap-1">
              <Drawer.Heading className="flex items-center gap-2">
                <Database className="size-4 text-accent" />
                {addon?.title ?? name}: saved variables
              </Drawer.Heading>
              <div className="flex flex-wrap items-center gap-1.5">
                {addon?.savedVariables.map((variable) => (
                  <Chip key={variable} size="sm" variant="soft" className="font-mono">
                    {variable}
                  </Chip>
                ))}
                {file?.text !== null && file?.bytes !== undefined && (
                  <span className="text-xs text-muted">
                    {formatBytes(file.bytes)} · {lines.toLocaleString()} lines
                  </span>
                )}
              </div>
            </Drawer.Header>
            <Drawer.Body className="flex min-h-0 flex-1 flex-col gap-3">
              <Tabs
                selectedKey={tab}
                onSelectionChange={(key) => setTab(String(key))}
                variant="secondary"
                className="flex min-h-0 flex-1 flex-col"
              >
                <Tabs.ListContainer>
                  <Tabs.List aria-label="Saved variables">
                    <Tabs.Tab id="file">
                      File
                      <Tabs.Indicator />
                    </Tabs.Tab>
                    <Tabs.Tab id="snapshots">
                      Snapshots
                      {snapshots.length > 0 && (
                        <Chip size="sm" variant="soft" color="accent" className="ml-1.5">
                          {snapshots.length}
                        </Chip>
                      )}
                      <Tabs.Indicator />
                    </Tabs.Tab>
                    <Tabs.Tab id="game">
                      From the game
                      {sources && sources.length > 0 && (
                        <Chip size="sm" variant="soft" color="accent" className="ml-1.5">
                          {sources.length}
                        </Chip>
                      )}
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  </Tabs.List>
                </Tabs.ListContainer>

                <Tabs.Panel id="file" className="flex min-h-0 flex-1 flex-col gap-2 pt-3">
                  {!file ? (
                    <div className="flex flex-col gap-2">
                      <Skeleton className="h-3 w-3/5 rounded" />
                      <Skeleton className="h-3 w-4/5 rounded" />
                      <Skeleton className="h-3 w-2/5 rounded" />
                    </div>
                  ) : isEditing ? (
                    <>
                      <TextField aria-label="The saved variables file" value={draft} onChange={setDraft}>
                        <TextArea
                          spellCheck={false}
                          className="min-h-[50vh] grow resize-none bg-[#0b0d10] font-mono text-[12px] leading-relaxed"
                        />
                      </TextField>
                      <p className="text-xs text-muted">
                        Saving replaces the file and reloads the game, as the game reads saved variables only as it
                        loads. Lua that does not load is refused.
                      </p>
                    </>
                  ) : file.text === null ? (
                    <EmptyState icon={<Database />}>
                      Nothing saved yet: the file is written at the next reload. Edit to write one now.
                    </EmptyState>
                  ) : (
                    <ScrollShadow
                      className="min-h-0 flex-1 rounded-lg border border-border bg-[#0b0d10]"
                      hideScrollBar={false}
                    >
                      <pre className="p-3 font-mono text-[12px] leading-relaxed whitespace-pre text-[#c9d1d9]">
                        {file.text}
                      </pre>
                    </ScrollShadow>
                  )}
                </Tabs.Panel>

                <Tabs.Panel id="snapshots" className="flex flex-col gap-3 pt-3">
                  <div className="flex items-center gap-2">
                    <TextField aria-label="The snapshot's label" value={label} onChange={setLabel} className="grow">
                      <Input
                        placeholder="A label: before the upgrade, a full bag…"
                        onKeyDown={(event) => {
                          if (event.key === "Enter") void snapshot.run();
                        }}
                      />
                    </TextField>
                    <Button size="sm" isPending={snapshot.isPending} onPress={() => void snapshot.run()}>
                      <Camera />
                      Keep the values now
                    </Button>
                  </div>
                  {snapshots.length === 0 ? (
                    <EmptyState icon={<Camera />}>
                      No snapshots yet: keep the values before trying something, and come back to them.
                    </EmptyState>
                  ) : (
                    <ul className="flex flex-col divide-y divide-separator">
                      {snapshots.map((entry) => (
                        <li key={entry.id} className="flex items-center gap-2 py-1.5">
                          <span className="flex min-w-0 grow flex-col">
                            <span className="truncate text-[13px]">{entry.label}</span>
                            <span className="text-xs text-muted">
                              {formatWhen(entry.at)} · {formatBytes(entry.bytes)}
                            </span>
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            isPending={restore.isPending}
                            onPress={() => void restore.run(entry.id)}
                          >
                            <ArrowUturnCcwLeft />
                            Restore
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            isIconOnly
                            aria-label={`Delete the snapshot ${entry.label}`}
                            onPress={() =>
                              void (name ? api.savedSnapshotDelete(name, entry.id).then(setSnapshots) : undefined)
                            }
                          >
                            <TrashBin />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-muted">
                    A snapshot keeps the values in the game as they are now. Restoring one replaces the file and reloads
                    the game.
                  </p>
                </Tabs.Panel>

                <Tabs.Panel id="game" className="flex flex-col gap-3 pt-3">
                  {sources === null ? (
                    <Skeleton className="h-3 w-3/5 rounded" />
                  ) : sources.length === 0 ? (
                    <EmptyState icon={<ArrowDownToSquare />}>
                      No file of {name}'s in the game's WTF folder. It is looked for beside the game's AddOns folders
                      among your addon folders (WTF/Account/…/SavedVariables).
                    </EmptyState>
                  ) : (
                    <ul className="flex flex-col divide-y divide-separator">
                      {sources.map((source) => (
                        <li key={source.path} className="flex items-center gap-2 py-1.5">
                          <span className="flex min-w-0 grow flex-col">
                            <span className="truncate text-[13px]">{source.label}</span>
                            <span className="truncate text-xs text-muted" title={source.path}>
                              {formatWhen(source.modified)} · {formatBytes(source.bytes)}
                            </span>
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            isPending={take.isPending}
                            onPress={() => void take.run(source.path)}
                          >
                            <ArrowDownToSquare />
                            Take in
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-muted">
                    Taking a file in sets the variables it holds over the ones in the game now; the others stay. The
                    game reloads with them. The game's files are only read, never changed.
                  </p>
                </Tabs.Panel>
              </Tabs>
            </Drawer.Body>
            <Drawer.Footer className="flex gap-2">
              <Button size="sm" variant="danger-soft" isPending={reset.isPending} onPress={() => setConfirming(true)}>
                <TrashBin />
                Reset
              </Button>
              <span className="grow" />
              {isEditing ? (
                <>
                  <Button size="sm" variant="tertiary" onPress={() => setDraft(null)}>
                    Cancel
                  </Button>
                  <Button size="sm" isPending={save.isPending} onPress={() => void save.run()}>
                    <FloppyDisk />
                    Save and reload
                  </Button>
                </>
              ) : (
                <>
                  {file?.text && <CopyButton text={file.text} label="Copy the file" />}
                  <Button size="sm" variant="tertiary" onPress={() => void read()}>
                    <ArrowRotateRight />
                    Read again
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={!file}
                    onPress={() => {
                      setTab("file");
                      setDraft(file?.text ?? "");
                    }}
                  >
                    <Pencil />
                    Edit
                  </Button>
                </>
              )}
            </Drawer.Footer>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
      <AlertDialog.Backdrop isOpen={isConfirming} onOpenChange={setConfirming}>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[420px]">
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <AlertDialog.Heading>Reset {name}'s saved variables?</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm text-muted">
                The file is deleted and the game reloads: the addon starts as if it had never run. Its settings are gone
                for good, but for the snapshots kept.
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                Keep them
              </Button>
              <Button slot="close" variant="danger" onPress={() => void reset.run()}>
                Reset
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </>
  );
};
