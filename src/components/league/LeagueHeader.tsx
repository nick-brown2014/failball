"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useEffect, useRef, useState } from "react";
import { useLeagueNav } from "./LeagueContext";
import { LEAGUE_PHASE_LABELS } from "@/lib/season/lifecycle";
import Brand from "../Brand";
import { Badge } from "../ui";

interface NavLink {
  label: string;
  href: string;
}

type NavItem =
  | { label: string; href: string; links?: undefined }
  | { label: string; href?: undefined; links: NavLink[] };

export default function LeagueHeader() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const {
    leagueId,
    leagueName,
    leagueSeason,
    phase,
    role,
    myTeamId,
    myTeamName,
  } = useLeagueNav();
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const base = `/leagues/${leagueId}`;
  const myTeamHref = myTeamId ? `${base}/teams/${myTeamId}` : null;
  const items: NavItem[] = [
    ...(myTeamHref ? [{ label: "My Team", href: myTeamHref }] : []),
    {
      label: "Players",
      links: [
        { label: "Available Players", href: `${base}/free-agents` },
        { label: "Waivers", href: `${base}/waivers` },
        { label: "Trades", href: `${base}/trades` },
      ],
    },
    { label: "Scores", href: `${base}/matchups` },
    { label: "Standings", href: `${base}/standings` },
    {
      label: "League",
      links: [
        { label: "League Home", href: `${base}/overview` },
        { label: "League History", href: `${base}/history` },
        { label: "Activity", href: `${base}/activity` },
        { label: "Draft Room", href: `${base}/draft` },
        { label: "Mock Draft", href: `${base}/draft/mock` },
        { label: "Draft Rankings", href: `${base}/draft/rankings` },
        { label: "Settings", href: `${base}/settings` },
        ...(role === "COMMISSIONER"
          ? [{ label: "Commissioner", href: `${base}/commissioner` }]
          : []),
      ],
    },
  ];

  const activeItem = items
    .flatMap((item) =>
      item.links
        ? item.links.map((link) => ({ href: link.href, item: item.label }))
        : [{ href: item.href, item: item.label }],
    )
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.item;

  useEffect(() => {
    const closeMenus = (event: MouseEvent) => {
      if (!groupRef.current?.contains(event.target as Node)) setOpenGroup(null);
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenGroup(null);
        setAccountOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("mousedown", closeMenus);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenus);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 w-full shadow-sm">
      <div className="shell-topbar">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 md:flex-nowrap sm:px-8">
          <Brand href="/dashboard" />
          <div className="flex min-w-0 grow items-center justify-end gap-4 text-sm md:gap-6">
            <Link href="/rules" className="hidden min-h-11 items-center md:inline-flex">Rules</Link>
            <Link href="/contact" className="hidden min-h-11 items-center md:inline-flex">Contact</Link>
            <div className="relative ml-auto min-w-0" ref={accountRef}>
              <button
                type="button"
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                onClick={() => setAccountOpen((open) => !open)}
                className="min-h-11 max-w-36 truncate rounded px-2 font-medium md:max-w-56"
              >
                {session?.user?.name || session?.user?.email || "Account"} ▾
              </button>
              {accountOpen && (
                <div className="shell-account-menu absolute right-0 top-full mt-2 w-44 rounded-md p-1 shadow-lg" role="menu">
                  <Link href="/dashboard" role="menuitem" className="block rounded px-3 py-3">Dashboard</Link>
                  <Link href="/inbox" role="menuitem" className="block rounded px-3 py-3">Action inbox</Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => signOut({ callbackUrl: "/" })}
                    className="block min-h-11 w-full rounded px-3 py-2 text-left"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="shell-league-banner">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8 md:py-5">
          <div className="min-w-0 flex-1 basis-48">
            <div className="mb-1.5 flex flex-wrap items-center gap-2.5">
              <span className="ui-eyebrow">Season {leagueSeason}</span>
              {phase && <Badge tone={phase === "COMPLETE" ? "final" : "provisional"}>{LEAGUE_PHASE_LABELS[phase]}</Badge>}
            </div>
            <span className="block break-words text-xl font-extrabold leading-tight tracking-tight md:text-2xl">{leagueName}</span>
            {myTeamName && <span className="mt-1 hidden text-xs text-muted md:block">Managing {myTeamName}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Link href="/inbox" className="shell-inbox text-link">Action inbox</Link>
            <Link href="/rules" className="inline-flex min-h-11 items-center md:hidden">Rules</Link>
            <Link href="/contact" className="inline-flex min-h-11 items-center md:hidden">Contact</Link>
            <button
              type="button"
              aria-expanded={mobileOpen}
              aria-controls="league-mobile-nav"
              onClick={() => setMobileOpen((open) => !open)}
              className="ui-button ui-button-secondary min-w-11 px-3 md:hidden"
              aria-label="Toggle league navigation"
            >
              <span aria-hidden="true">{mobileOpen ? "✕" : "☰"}</span>
              <span aria-hidden="true">Menu</span>
            </button>
          </div>
        </div>
      </div>
      <div className="border-b border-line bg-surface">
        <div className="mx-auto hidden max-w-7xl items-center gap-1 px-4 md:flex sm:px-8" ref={groupRef}>
          {items.map((item) => {
            const active = activeItem === item.label;
            const tabClass = "shell-tab";
            if (!item.links) {
              return (
                <Link key={item.label} href={item.href} className={tabClass} data-active={active} aria-current={active ? "page" : undefined}>
                  {item.label}
                </Link>
              );
            }
            const open = openGroup === item.label;
            return (
              <div key={item.label} className="relative">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-haspopup="menu"
                  onClick={() => setOpenGroup(open ? null : item.label)}
                  className={tabClass}
                  data-active={active}
                >
                  {item.label} ▾
                </button>
                {open && (
                  <div className="shell-menu absolute left-0 top-full z-50 min-w-48 p-1" role="menu">
                    {item.links.map((link) => (
                      <Link key={link.href} href={link.href} role="menuitem" aria-current={pathname === link.href ? "page" : undefined} onClick={() => setOpenGroup(null)} className="block min-h-11 rounded px-3 py-3 text-sm">
                        {link.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {mobileOpen && (
          <nav id="league-mobile-nav" aria-label="League navigation" className="max-h-[55dvh] space-y-4 overflow-y-auto px-4 py-4 md:hidden">
            {items.map((item) => {
              const headingClass = `border-l-4 pl-3 text-sm font-bold ${activeItem === item.label ? "border-link text-link" : "border-transparent text-ink"}`;
              if (!item.links) {
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={activeItem === item.label ? "page" : undefined}
                    className={`flex min-h-11 items-center ${headingClass}`}
                  >
                    {item.label}
                  </Link>
                );
              }
              return (
                <div key={item.label}>
                  <div className={`mb-1 ${headingClass}`}>{item.label}</div>
                  <div className="grid grid-cols-2 gap-1 pl-3">
                    {item.links.map((link) => (
                      <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined} onClick={() => setMobileOpen(false)} className="flex min-h-11 items-center rounded px-2 py-2 text-sm text-muted hover:bg-subtle hover:text-ink">
                        {link.label}
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </nav>
        )}
      </div>
    </header>
  );
}
