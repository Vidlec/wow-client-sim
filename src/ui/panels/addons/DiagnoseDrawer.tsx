// What the simulator found in an addon's code (lua/diagnostics.lua), in a drawer from the right, four tabs:
//   Profile    its functions by their own time: calls, average, worst, memory made, what set them going; live
//   Globals    the globals its code created (forgotten locals first) and the game's it replaced (taint in the game)
//   Stand-ins  what it reached that the simulator only pretends to have, and where
//   Blocked    the protected actions refused to it (the taint log), with the code's path to each
import { ArrowRotateRight, Pulse } from "@gravity-ui/icons";
import { Button, Chip, Drawer, Skeleton, Tabs, Tooltip, toast } from "@heroui/react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { EmptyState } from "../../components/bits.tsx";
import { api } from "../../sim/api.ts";
import type { CatalogAddon, CreatedGlobal, DiagnosticsReport } from "../../sim/types.ts";

type Props = { addon: CatalogAddon | null; onClose: () => void };

const REFRESH_MS = 1500;

const formatNumber = (value: number, places = 2): string =>
  value.toLocaleString(undefined, { maximumFractionDigits: places, minimumFractionDigits: 0 });

const Where = ({ where }: { where?: string | undefined }) =>
  where ? <span className="font-mono text-[11px] text-muted">{where}</span> : null;

const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-xs leading-relaxed text-muted">{children}</p>
);

const Group = ({ title, tone, children }: { title: string; tone?: string; children: ReactNode }) => (
  <section className="flex flex-col gap-1">
    <h4 className={`text-[12px] font-semibold ${tone ?? ""}`}>{title}</h4>
    <ul className="flex flex-col divide-y divide-separator">{children}</ul>
  </section>
);

const GlobalRow = ({ entry }: { entry: CreatedGlobal }) => (
  <li className="flex flex-col gap-0.5 py-1.5">
    <span className="flex items-baseline gap-2">
      <span className="font-mono text-[12px]">{entry.name}</span>
      <Where where={entry.where} />
    </span>
    <span className="text-[11.5px] text-muted">{entry.reason}</span>
  </li>
);

const ProfileTab = ({ report, onReset }: { report: DiagnosticsReport; onReset: () => void }) => {
  const { profile } = report;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="text-[13px]">
          <span className="font-mono font-semibold">{formatNumber(profile.msPerSecond, 3)}</span> ms a second
        </span>
        <span className="text-[13px]">
          <span className="font-mono font-semibold">{formatNumber(profile.kbPerSecond, 1)}</span> KB of memory made a
          second
        </span>
        <span className="text-xs text-muted">over {formatNumber(profile.seconds, 1)} s of game time</span>
        <span className="grow" />
        <Button size="sm" variant="tertiary" onPress={onReset}>
          <ArrowRotateRight />
          Start again
        </Button>
      </div>
      {profile.functions.length === 0 ? (
        <EmptyState icon={<Pulse />}>None of its code has run since the profile started.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-separator">
          <table className="w-full text-[12px]">
            <thead className="bg-surface-secondary text-left text-[11px] text-muted">
              <tr>
                <th className="px-2 py-1.5 font-medium">Function</th>
                <th className="px-2 py-1.5 font-medium">Set going by</th>
                <th className="px-2 py-1.5 text-right font-medium">Calls</th>
                <th className="px-2 py-1.5 text-right font-medium">ms</th>
                <th className="px-2 py-1.5 text-right font-medium">Average</th>
                <th className="px-2 py-1.5 text-right font-medium">Worst</th>
                <th className="px-2 py-1.5 text-right font-medium">KB</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {profile.functions.map((entry) => (
                <tr key={entry.where}>
                  <td className="px-2 py-1 font-mono">{entry.where}</td>
                  <td className="px-2 py-1">
                    <Tooltip delay={300}>
                      <Tooltip.Trigger>
                        <span className="font-mono text-[11px] text-accent">{entry.trigger}</span>
                      </Tooltip.Trigger>
                      <Tooltip.Content>
                        {entry.triggers.map((trigger) => `${trigger.name}: ${trigger.ms} ms`).join(" · ")}
                      </Tooltip.Content>
                    </Tooltip>
                  </td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{entry.calls.toLocaleString()}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{formatNumber(entry.ms, 2)}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{formatNumber(entry.average, 4)}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{formatNumber(entry.peak, 2)}</td>
                  <td className="px-2 py-1 text-right font-mono tabular-nums">{formatNumber(entry.kb, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Note>
        Each function's own time: what it calls in another addon counts there. Memory is what the heap grew while its
        code ran; a garbage collection on the way counts nothing, so it can only read low. A busy OnUpdate or an event
        heard often is where an addon's time usually goes.
      </Note>
    </div>
  );
};

const GlobalsTab = ({ report }: { report: DiagnosticsReport }) => {
  const byVerdict = (verdict: CreatedGlobal["verdict"]): CreatedGlobal[] =>
    report.globals.filter((entry) => entry.verdict === verdict);
  const leaks = byVerdict("leak");
  const shared = byVerdict("shared");
  const fine = byVerdict("fine");
  return (
    <div className="flex flex-col gap-4">
      {leaks.length === 0 && shared.length === 0 && report.replaced.length === 0 && (
        <EmptyState icon={<Pulse className="text-success" />}>
          No leaked globals, and nothing of the game's replaced.
        </EmptyState>
      )}
      {leaks.length > 0 && (
        <Group title={`Likely forgotten locals (${leaks.length})`} tone="text-warning">
          {leaks.map((entry) => (
            <GlobalRow key={entry.name} entry={entry} />
          ))}
        </Group>
      )}
      {report.replaced.length > 0 && (
        <Group title={`The game's globals it replaced (${report.replaced.length})`} tone="text-danger">
          {report.replaced.map((entry) => (
            <li key={entry.name} className="flex flex-col gap-0.5 py-1.5">
              <span className="flex items-baseline gap-2">
                <span className="font-mono text-[12px]">{entry.name}</span>
                <span className="text-[11px] text-muted">{entry.type}</span>
                <Where where={entry.where} />
              </span>
              <span className="text-[11.5px] text-muted">{entry.note}</span>
            </li>
          ))}
        </Group>
      )}
      {shared.length > 0 && (
        <Group title={`Names another addon may share (${shared.length})`}>
          {shared.map((entry) => (
            <GlobalRow key={entry.name} entry={entry} />
          ))}
        </Group>
      )}
      {fine.length > 0 && (
        <Group title={`Meant (${fine.length})`} tone="text-muted">
          {fine.map((entry) => (
            <GlobalRow key={entry.name} entry={entry} />
          ))}
        </Group>
      )}
      <Note>
        Every global its code created, with the line that did. In the game a replaced global taints the game's code that
        reads it, which can block the game's own protected actions later: hook the game's functions with hooksecurefunc
        instead. Frames' names are the game's doing and are not listed.
      </Note>
    </div>
  );
};

const StubsTab = ({ report }: { report: DiagnosticsReport }) => (
  <div className="flex flex-col gap-3">
    {report.stubs.length === 0 ? (
      <EmptyState icon={<Pulse className="text-success" />}>
        Everything its code called is simulated: none of it was a stand-in.
      </EmptyState>
    ) : (
      <ul className="flex flex-col divide-y divide-separator">
        {report.stubs.map((stub) => {
          const [name, note] = stub.name.split(" (");
          return (
            <li key={stub.name} className="flex items-baseline gap-2 py-1.5 text-[12px]">
              <span className="w-12 shrink-0 text-right font-mono text-[11px] text-muted">{stub.count}×</span>
              <span className="flex min-w-0 flex-col">
                <span className="font-mono break-words">{name}</span>
                {note && <span className="text-[11px] text-muted">({note}</span>}
              </span>
              <span className="grow" />
              <Where where={stub.where} />
            </li>
          );
        })}
      </ul>
    )}
    <Note>
      The simulator only pretends these exist: they answer something plausible (nothing, zero, an empty list), which may
      not be what the game answers. Check those paths in the game. The line shown is the first of the addon's that
      reached each one; a call made as `return Function()` leaves no line to find.
    </Note>
  </div>
);

const BlockedTab = ({ report }: { report: DiagnosticsReport }) => (
  <div className="flex flex-col gap-3">
    {report.blocked.length === 0 ? (
      <EmptyState icon={<Pulse className="text-success" />}>No protected action of its was refused.</EmptyState>
    ) : (
      <ul className="flex flex-col gap-2">
        {report.blocked.map((entry) => (
          <li
            key={`${entry.kind}${entry.action}${entry.stack}`}
            className="flex flex-col gap-1 rounded-lg border border-separator p-2"
          >
            <span className="flex flex-wrap items-center gap-2 text-[12px]">
              <Chip size="sm" variant="soft" color={entry.kind === "blocked" ? "danger" : "warning"}>
                {entry.kind === "blocked" ? "ADDON_ACTION_BLOCKED" : "ADDON_ACTION_FORBIDDEN"}
              </Chip>
              <span className="font-mono">{entry.action}</span>
              <span className="text-[11px] text-muted">
                {entry.count}× · last at {formatNumber(entry.time, 1)} s{entry.inCombat ? " · in combat" : ""}
              </span>
            </span>
            {entry.stack && (
              <pre className="overflow-x-auto rounded bg-[#0b0d10] p-2 font-mono text-[11px] leading-relaxed text-[#c9d1d9]">
                {entry.stack}
              </pre>
            )}
          </li>
        ))}
      </ul>
    )}
    <Note>
      In combat the game refuses an addon's code to show, hide, move or resize a protected frame (a secure button, the
      action bars, unit frames), and refuses protected functions (targeting, casting) to an addon at any time. Do such
      changes before combat (PLAYER_REGEN_DISABLED) or after it (PLAYER_REGEN_ENABLED), or with secure templates and
      attributes. The stack shows the path the addon's code took to the action.
    </Note>
  </div>
);

export const DiagnoseDrawer = ({ addon, onClose }: Props) => {
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [tab, setTab] = useState("profile");
  const name = addon?.name ?? null;
  const nameRef = useRef(name);
  nameRef.current = name;

  // (an answer for an addon no longer shown is dropped)
  const read = useCallback(async (): Promise<void> => {
    if (!name) return;
    try {
      const answer = await api.diagnostics(name);
      if (nameRef.current === name) setReport(answer);
    } catch (error) {
      if (nameRef.current === name) toast.danger("The findings did not come", { description: String(error) });
    }
  }, [name]);

  useEffect(() => {
    setReport(null);
    if (!name) return;
    void read();
    const timer = window.setInterval(() => void read(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [name, read]);

  const resetProfile = async (): Promise<void> => {
    await api.resetProfile();
    await read();
  };

  const leaks = report?.globals.filter((entry) => entry.verdict === "leak").length ?? 0;
  const tabs = report
    ? [
        { id: "profile", label: "Profile", count: null },
        { id: "globals", label: "Globals", count: leaks + report.replaced.length || null },
        { id: "stubs", label: "Stand-ins", count: report.stubs.length || null },
        { id: "blocked", label: "Blocked", count: report.blocked.length || null },
      ]
    : [];

  return (
    <Drawer.Backdrop isOpen={addon !== null} onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content placement="right">
        <Drawer.Dialog className="flex h-full w-[min(760px,94vw)] max-w-none flex-col">
          <Drawer.CloseTrigger />
          <Drawer.Header className="flex flex-col gap-1">
            <Drawer.Heading className="flex items-center gap-2">
              <Pulse className="size-4 text-accent" />
              {addon?.title ?? name}: diagnose
            </Drawer.Heading>
            <p className="text-xs text-muted">
              What the simulator saw its code do since the game loaded, which the game never tells you.
            </p>
          </Drawer.Header>
          <Drawer.Body className="flex min-h-0 flex-1 flex-col gap-3">
            {!report ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-3 w-3/5 rounded" />
                <Skeleton className="h-3 w-4/5 rounded" />
                <Skeleton className="h-3 w-2/5 rounded" />
              </div>
            ) : (
              <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key))} variant="secondary">
                <Tabs.ListContainer>
                  <Tabs.List aria-label="Findings">
                    {tabs.map((entry) => (
                      <Tabs.Tab key={entry.id} id={entry.id}>
                        {entry.label}
                        {entry.count !== null && (
                          <Chip
                            size="sm"
                            variant="soft"
                            color={entry.id === "profile" ? "accent" : "warning"}
                            className="ml-1.5"
                          >
                            {entry.count}
                          </Chip>
                        )}
                        <Tabs.Indicator />
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                </Tabs.ListContainer>
                <Tabs.Panel id="profile" className="pt-3">
                  <ProfileTab report={report} onReset={() => void resetProfile()} />
                </Tabs.Panel>
                <Tabs.Panel id="globals" className="pt-3">
                  <GlobalsTab report={report} />
                </Tabs.Panel>
                <Tabs.Panel id="stubs" className="pt-3">
                  <StubsTab report={report} />
                </Tabs.Panel>
                <Tabs.Panel id="blocked" className="pt-3">
                  <BlockedTab report={report} />
                </Tabs.Panel>
              </Tabs>
            )}
          </Drawer.Body>
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  );
};
