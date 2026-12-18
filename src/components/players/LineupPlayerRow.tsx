"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { InjuryPill, KickoffByeBadge, ProjectionBadge } from "./WeeklyCues";
import type { WeeklyPlayerCue, WeeklyProjectionSummary } from "@/lib/projections/weekly";
import type { LineupRow, SwappablePlayer } from "@/lib/lineup/swaps";

export interface LineupPlayer extends SwappablePlayer {
  player: { fullName: string; nflTeam: string | null; injuryStatus: string | null } | null;
  cue?: WeeklyPlayerCue | null;
  projection?: WeeklyProjectionSummary | null;
}

const playerName = (player: LineupPlayer) => player.player?.fullName ?? player.externalPlayerId;

export default function LineupPlayerRow({ row, candidates, open, disabled, busy, onToggle, onClose, onSwap }: {
  row: LineupRow<LineupPlayer>;
  candidates: LineupPlayer[];
  open: boolean;
  disabled: boolean;
  busy: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSwap: (candidateId: string) => Promise<boolean>;
}) {
  const pickerId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const player = row.player;
  useEffect(() => { if (open) firstChoice.current?.focus(); }, [open]);

  return (
    <div className="lineup-row" data-slot={row.slot} data-player-id={player?.externalPlayerId}
      data-reserve={row.slot === "BENCH" || row.slot === "IR"}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) { onClose(); trigger.current?.focus(); }
      }}>
      <div className="lineup-row-content">
        <button ref={trigger} type="button" className="lineup-swap-trigger"
          aria-label={player ? `Swap ${playerName(player)}` : `Fill ${row.label}`}
          aria-expanded={open} aria-controls={pickerId} disabled={disabled || busy} onClick={onToggle}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>SWAP</span>
        </button>
        <span className="lineup-slot-label" aria-label={`Slot ${row.label}`}>{row.label}</span>
        <div className="lineup-row-identity">
          {player ? <>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <Link href={`/players/${player.externalPlayerId}`} className="lineup-row-name">{playerName(player)}</Link>
              <span className="text-xs text-muted">{player.position} · {player.player?.nflTeam ?? "FA"}</span>
              {player.locked && <span title="Locked" aria-label="Locked" className="lineup-lock">Locked</span>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <InjuryPill status={player.player?.injuryStatus ?? player.cue?.injuryStatus} />
              <KickoffByeBadge cue={player.cue} />
            </div>
          </> : <p className="text-sm text-muted">Empty <span className="hidden sm:inline">· Choose a player for this slot</span></p>}
        </div>
        {player && <div className="lineup-row-projection"><ProjectionBadge projection={player.projection} /></div>}
      </div>
      {open && <div id={pickerId} role="region" aria-label={`Players available for ${row.label}`} className="lineup-swap-picker">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">Choose a player · eligible, unlocked swaps only · saves automatically</p>
          <button type="button" className="ui-button ui-button-ghost text-xs" disabled={busy} onClick={() => { onClose(); trigger.current?.focus(); }}>Cancel</button>
        </div>
        {candidates.length ? <ul className="space-y-1">{candidates.map((candidate, index) => <li key={candidate.externalPlayerId}>
          <button ref={index === 0 ? firstChoice : undefined} type="button" className="lineup-swap-choice"
            disabled={busy} aria-label={`Swap in ${playerName(candidate)} for ${row.label}`}
            onClick={async () => { if (await onSwap(candidate.externalPlayerId)) trigger.current?.focus(); }}>
            <span className="min-w-0"><span className="block font-semibold">{playerName(candidate)}</span>
              <span className="text-xs text-muted">{candidate.position} · {candidate.player?.nflTeam ?? "FA"} · Currently {candidate.slot}</span></span>
            <span className="text-xs font-semibold text-link">{player ? "Swap" : "Move here"} →</span>
          </button>
        </li>)}</ul> : <p className="py-3 text-sm text-muted">No eligible unlocked players are available for this slot.</p>}
      </div>}
    </div>
  );
}
