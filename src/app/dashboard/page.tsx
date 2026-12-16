"use client";

import { useSession, signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import Link from "next/link";
import Navigation from "@/components/Navigation";
import { Badge, Button, Card, EmptyState, Input } from "@/components/ui";

interface UserData {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  emailNotificationsEnabled: boolean;
  createdAt: string;
  memberships: Array<{
    id: string;
    role: string;
    league: {
      id: string;
      name: string;
      season: number;
    };
  }>;
  teams: Array<{
    id: string;
    name: string;
    league: {
      id: string;
      name: string;
    };
  }>;
}

export default function Dashboard() {
  const { data: session, status } = useSession();
  const [userData, setUserData] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState("");
  const [isSavingName, setIsSavingName] = useState(false);
  const [isSavingNotifications, setIsSavingNotifications] = useState(false);

  const fetchUserData = async () => {
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/auth/me");
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Unable to load your account");
      }

      setUserData(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load your account");
    } finally {
      setLoading(false);
    }
  };

  const handleNotificationPreference = async (enabled: boolean) => {
    setIsSavingNotifications(true);
    setError("");

    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ emailNotificationsEnabled: enabled }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to update email notifications");
      }
      setUserData((current) =>
        current
          ? {
              ...current,
              emailNotificationsEnabled: data.user.emailNotificationsEnabled,
            }
          : current,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "An error occurred while updating email notifications",
      );
    } finally {
      setIsSavingNotifications(false);
    }
  };

  useEffect(() => {
    if (status === "authenticated") {
      fetchUserData();
    } else if (status === "unauthenticated") {
      setLoading(false);
    }
  }, [status]);

  const handleStartEditing = () => {
    setEditedName(userData?.name || session?.user?.name || "");
    setIsEditingName(true);
    setError("");
  };

  const handleCancelEditing = () => {
    setIsEditingName(false);
    setEditedName("");
    setError("");
  };

  const handleSaveName = async () => {
    if (!editedName.trim()) {
      setError("Name cannot be empty");
      return;
    }

    setIsSavingName(true);
    setError("");

    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: editedName.trim() }),
      });

      if (res.ok) {
        const data = await res.json();
        if (userData) {
          setUserData({ ...userData, name: data.user.name });
        }
        setIsEditingName(false);
        setEditedName("");
      } else {
        const errorData = await res.json();
        setError(errorData.error || "Failed to update name");
      }
    } catch {
      setError("An error occurred while updating your name");
    } finally {
      setIsSavingName(false);
    }
  };

  if (status === "loading" || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg">Loading...</div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Access Denied</h1>
          <p className="mb-4">You must be signed in to view this page.</p>
          <Link
            href="/auth/signin"
            className="text-orange-600 hover:text-orange-500"
          >
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  if (!userData) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Unable to Load Dashboard</h1>
          <p className="text-red-600 dark:text-red-400 mb-4">
            {error || "Unable to load your account"}
          </p>
          <button
            onClick={fetchUserData}
            className="px-4 py-2 text-sm font-medium text-white bg-orange-600 rounded-md hover:bg-orange-700"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const displayData = userData;
  const displayName = session?.user?.name || session?.user?.email;

  return (
    <div className="font-sans min-h-screen w-full">
      <Navigation />
      <main className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:px-8 lg:grid-cols-3 lg:py-10">
        <div className="flex flex-wrap items-end justify-between gap-5 border-b border-line pb-8 lg:col-span-3">
          <div>
            <p className="ui-eyebrow mb-3">Sunday blooper reel / Your clubhouse</p>
            <h1 className="text-4xl font-extrabold md:text-5xl">Dashboard</h1>
            <p className="mt-3 text-sm text-muted">Bad football. Great company. Your leagues start here.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/inbox" className="ui-button ui-button-primary">Action inbox <span aria-hidden="true">↗</span></Link>
            <Button variant="ghost"
              onClick={() => signOut({ callbackUrl: "/" })}
            >
              Sign Out
            </Button>
          </div>
        </div>

        {error && (
          <div role="alert" className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded lg:col-span-3">
            {error}
          </div>
        )}

        <Card className="min-w-0 self-start p-5 lg:col-start-3 lg:row-start-2">
          <p className="ui-eyebrow mb-5">Manager profile</p>
          <div className="mb-4">
            {isEditingName ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xl font-semibold">Welcome,</span>
                <Input
                  type="text"
                  value={editedName}
                  onChange={(e) => setEditedName(e.target.value)}
                  className="text-lg font-semibold"
                  disabled={isSavingName}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveName();
                    if (e.key === "Escape") handleCancelEditing();
                  }}
                />
                <Button
                  onClick={handleSaveName}
                  disabled={isSavingName}
                >
                  {isSavingName ? "Saving..." : "Save"}
                </Button>
                <Button variant="secondary"
                  onClick={handleCancelEditing}
                  disabled={isSavingName}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <h2 className="min-w-0 break-words text-xl font-semibold">Welcome, {displayName}!</h2>
                <button
                  onClick={handleStartEditing}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded text-muted hover:bg-subtle"
                  title="Edit name"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                    />
                  </svg>
                </button>
              </div>
            )}
          </div>

          {displayData && (
            <div className="space-y-2 break-words text-sm text-muted">
              <p>
                <span className="font-medium">Email:</span> {displayData.email}
              </p>
              <p>
                <span className="font-medium">Member since:</span>{" "}
                {new Date(displayData.createdAt).toLocaleDateString()}
              </p>
            </div>
          )}

          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
            <label className="flex items-center justify-between gap-4">
              <span>
                <span className="block font-medium">League event emails</span>
                <span className="block text-sm text-gray-500 dark:text-gray-400">
                  Trade updates and waiver claim results
                </span>
              </span>
              <input
                type="checkbox"
                checked={displayData.emailNotificationsEnabled}
                disabled={isSavingNotifications}
                onChange={(event) =>
                  handleNotificationPreference(event.target.checked)
                }
                className="h-5 w-5 accent-orange-600"
              />
            </label>
            <Link
              href="/auth/forgot-password"
              className="mt-4 inline-block text-sm font-medium text-orange-600 hover:text-orange-500"
            >
              Reset password
            </Link>
          </div>
        </Card>

        <div className="grid min-w-0 content-start gap-6 lg:col-span-2 lg:col-start-1 lg:row-start-2">
          <Card className="min-w-0 p-5 sm:p-6">
            <div className="mb-5 flex items-center justify-between gap-2">
              <h2 className="text-xl font-bold">Your Leagues</h2>
              <span className="score text-sm text-muted">{String(displayData.memberships.length).padStart(2, "0")}</span>
            </div>
            {displayData?.memberships && displayData.memberships.length > 0 ? (
              <ul className="space-y-2">
                {displayData.memberships.map((membership) => (
                  <a
                    href={`/leagues/${membership.league.id}`}
                    key={membership.id}
                    className="group flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-background p-4 hover:border-link"
                  >
                    <div className="min-w-0 flex-1 basis-40">
                      <span className="block break-words font-semibold">
                        {membership.league.name}
                      </span>
                      <span className="mt-1 block text-xs text-muted">
                        Season {membership.league.season}
                      </span>
                    </div>
                    <Badge tone={membership.role === "COMMISSIONER" ? "provisional" : "scheduled"}>
                      {membership.role}
                    </Badge>
                  </a>
                ))}
              </ul>
            ) : (
              <EmptyState>
                You haven&apos;t joined any leagues yet.
              </EmptyState>
            )}
            <a
              href="/leagues/join"
              className="ui-button ui-button-secondary mt-5 w-full"
            >
              Join or Create a League
            </a>
          </Card>

          <Card className="min-w-0 p-5 sm:p-6">
            <h2 className="text-xl font-bold mb-5">Your Teams</h2>
            {displayData?.teams && displayData.teams.length > 0 ? (
              <ul className="space-y-2">
                {displayData.teams.map((team) => (
                  <li
                    key={team.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line p-4"
                  >
                    <span className="min-w-0 break-words font-semibold">{team.name}</span>
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="min-w-0 break-words text-xs text-muted">
                        {team.league.name}
                      </span>
                      <Link
                        href={`/leagues/${team.league.id}/teams/${team.id}`}
                        className="ui-button ui-button-secondary shrink-0"
                      >
                        Roster
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>
                You don&apos;t have any teams yet.
              </EmptyState>
            )}
          </Card>
        </div>
      </main>
    </div>
  );
}
