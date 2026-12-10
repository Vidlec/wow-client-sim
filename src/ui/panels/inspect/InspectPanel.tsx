// The Inspect panel, as the game's /fstack: every frame under the mouse, top first, each with its box on the game. A
// row pointed at shows its frame's box alone; a row pressed opens its details, whose parents and children open theirs.
// A frame not on the screen cannot be pointed at: found by its name instead, its details say why it is not there.
import { CurlyBrackets, HandPointUp, Magnifier } from "@gravity-ui/icons";
import { Chip, Kbd, SearchField, toast } from "@heroui/react";
import { useEffect, useState } from "react";
import { EmptyState, SwitchRow } from "../../components/bits.tsx";
import { Section } from "../../components/Section.tsx";
import { getGameScreen, useInspectedFrames } from "../../shell/screen.ts";
import { api } from "../../sim/api.ts";
import { setPref, usePref } from "../../sim/prefs.ts";
import type { FoundFrame, InspectedFrameInfo } from "../../sim/types.ts";
import { FrameDetails } from "./FrameDetails.tsx";

export const InspectPanel = () => {
  const isOn = usePref("inspectOn");
  const isHeld = usePref("inspectHeld");
  const isDrawnOnly = usePref("inspectDrawnOnly");
  const frames = useInspectedFrames() ?? [];
  const [details, setDetails] = useState<InspectedFrameInfo | null>(null);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<FoundFrame[]>([]);

  // (a moment after the typing stops; an answer for older text is dropped)
  useEffect(() => {
    const text = search.trim();
    if (text.length < 2) {
      setFound([]);
      return;
    }
    let isLive = true;
    const timer = window.setTimeout(() => {
      api
        .findFrames(text)
        .then((frames) => isLive && setFound(frames))
        .catch(() => isLive && setFound([]));
    }, 200);
    return () => {
      isLive = false;
      window.clearTimeout(timer);
    };
  }, [search]);

  const open = async (id: number): Promise<void> => {
    try {
      const info = await api.frameInfo(id);
      if (info.error) toast.danger(info.error);
      else {
        setDetails(info);
        // (below the lists: brought into sight, a frame found by name having its list above)
        window.setTimeout(
          () => document.getElementById("frame-details")?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
          50,
        );
      }
    } catch (error) {
      toast.danger("The frame's details did not come", { description: String(error) });
    }
  };

  return (
    <>
      <Section title="A frame by its name" icon={<Magnifier className="size-3.5" />}>
        <SearchField aria-label="A frame's name" value={search} onChange={setSearch} fullWidth>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="MyAddonFrame: one that does not show, too" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        {found.length > 0 && (
          <ul className="flex flex-col overflow-hidden rounded-xl border border-separator">
            {found.map((frame) => (
              <li key={frame.id} className="border-separator border-b last:border-b-0">
                <button
                  type="button"
                  className={`inspect-row flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-secondary ${details?.frameId === frame.id ? "is-open" : ""}`}
                  onMouseEnter={() => getGameScreen()?.highlightFrame(frame.id)}
                  onMouseLeave={() => getGameScreen()?.highlightFrame(null)}
                  onClick={() => void open(frame.id)}
                >
                  <span className="min-w-0 grow truncate font-mono text-[12px]">{frame.name}</span>
                  <span className="shrink-0 text-[11px] text-muted">
                    {frame.type}
                    {frame.visible ? "" : " · not shown"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {search.trim().length >= 2 && found.length === 0 && (
          <p className="text-xs text-muted">No frame of that name.</p>
        )}
      </Section>

      <Section title="Frames under the mouse" icon={<CurlyBrackets className="size-3.5" />}>
        <SwitchRow
          label="Show them, as /fstack"
          description="Each with its box over the game; the top one first"
          isSelected={isOn}
          onChange={(value) => setPref("inspectOn", value)}
        />
        <SwitchRow
          label="Hold the list"
          description={
            <>
              It stays as it is while the mouse moves on (holding{" "}
              <Kbd className="text-[10px]">
                <Kbd.Content>Alt</Kbd.Content>
              </Kbd>{" "}
              over the game does the same)
            </>
          }
          isSelected={isHeld}
          onChange={(value) => setPref("inspectHeld", value)}
        />
        <SwitchRow
          label="Only frames that draw something or take the mouse"
          description="Off: every frame under the mouse, the full-screen containers and model scenes too, as /fstack lists them"
          isSelected={isDrawnOnly}
          onChange={(value) => setPref("inspectDrawnOnly", value)}
        />
      </Section>

      {!isOn ? (
        <EmptyState icon={<HandPointUp />}>Switch it on, then point at the game.</EmptyState>
      ) : frames.length === 0 ? (
        <EmptyState icon={<HandPointUp />}>Point at the game: the frames under the mouse are listed here.</EmptyState>
      ) : (
        <ul
          className="flex flex-col overflow-hidden rounded-xl border border-separator"
          onMouseLeave={() => getGameScreen()?.highlightFrame(null)}
        >
          {frames.map((frame, index) => (
            <li key={frame.id} className="border-separator border-b last:border-b-0">
              <button
                type="button"
                className={`inspect-row flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2 text-left hover:bg-surface-secondary ${details?.frameId === frame.id ? "is-open" : ""}`}
                onMouseEnter={() => getGameScreen()?.highlightFrame(frame.id)}
                onFocus={() => getGameScreen()?.highlightFrame(frame.id)}
                onClick={() => void open(frame.id)}
              >
                <span className={`truncate font-mono text-[12px] ${index === 0 ? "text-[#ff8ae6]" : ""}`}>
                  {frame.name}
                </span>
                <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                  <Chip size="sm" variant="soft" className="h-4 px-1 text-[10px]">
                    {frame.type}
                  </Chip>
                  {frame.strata}:{frame.level}
                  {frame.mouse && <span className="text-accent">· mouse</span>}· {Math.round(frame.w)}×
                  {Math.round(frame.h)}
                  {frame.creator ? ` · made by ${frame.creator}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {details && (
        <div id="frame-details">
          <Section title="Frame" icon={<CurlyBrackets className="size-3.5" />}>
            <FrameDetails info={details} onOpen={(id) => void open(id)} onClose={() => setDetails(null)} />
          </Section>
        </div>
      )}
    </>
  );
};
