"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, UserRound } from "lucide-react";

interface Profile {
  displayName: string;
  email: string;
  phone: string | null;
  department: string | null;
  roleName: string | null;
}

async function send(url: string, method: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.error ?? "Couldn't save. Try again.";
  } catch {
    return "Couldn't reach the server. Try again.";
  }
}

export default function ProfileClient({
  profile,
  first,
  mustChangePassword,
}: {
  profile: Profile;
  first: boolean;
  mustChangePassword: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(profile.displayName);
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    const error = await send("/api/profile", "PATCH", { displayName: name, phone: phone || null });
    setSavingProfile(false);
    setProfileMsg(error ? { ok: false, text: error } : { ok: true, text: "Saved." });
    if (!error) router.refresh();
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      setPwMsg({ ok: false, text: "The new passwords don't match." });
      return;
    }
    setSavingPw(true);
    const error = await send("/api/profile/password", "POST", { currentPassword: current, newPassword: next });
    setSavingPw(false);
    if (error) {
      setPwMsg({ ok: false, text: error });
      return;
    }
    setCurrent("");
    setNext("");
    setConfirm("");
    setPwMsg({ ok: true, text: "Password changed." });
    if (mustChangePassword) {
      router.replace("/");
      router.refresh();
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold text-ink">My profile</h1>

      {first && mustChangePassword && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Welcome! Please set your own password before you continue. Use the temporary password from your administrator as
          the current password.
        </div>
      )}

      <form onSubmit={saveProfile} className="ui-card space-y-4 p-5">
        <h2 className="ui-section-title">
          <UserRound className="h-4 w-4 text-brand" aria-hidden="true" />
          Details
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="ui-label">Name</span>
            <input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
          </label>
          <label className="flex flex-col gap-1">
            <span className="ui-label">Phone</span>
            <input className="ui-input" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
          </label>
          <div className="flex flex-col gap-1">
            <span className="ui-label">Email</span>
            <span className="text-[13px] text-ink">{profile.email}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="ui-label">Role</span>
            <span className="text-[13px] text-ink">{profile.roleName ?? "No role yet"}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="ui-label">Department</span>
            <span className="text-[13px] text-ink">{profile.department ?? "—"}</span>
          </div>
        </div>
        <p className="text-[12px] text-muted">Your email, role and department are set by your administrator.</p>
        <div className="flex items-center justify-end gap-3">
          {profileMsg && (
            <span className={`text-[13px] ${profileMsg.ok ? "text-emerald-700" : "text-red-700"}`}>{profileMsg.text}</span>
          )}
          <button
            type="submit"
            disabled={savingProfile || mustChangePassword}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {savingProfile ? "Saving…" : "Save details"}
          </button>
        </div>
      </form>

      <form onSubmit={changePassword} className="ui-card space-y-4 p-5">
        <h2 className="ui-section-title">
          <KeyRound className="h-4 w-4 text-brand" aria-hidden="true" />
          Change password
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="ui-label">Current password</span>
            <input
              type="password"
              className="ui-input"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="ui-label">New password</span>
            <input
              type="password"
              className="ui-input"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              required
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="ui-label">Repeat new password</span>
            <input
              type="password"
              className="ui-input"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              required
            />
          </label>
        </div>
        <p className="text-[12px] text-muted">At least 8 characters, with a letter and a number.</p>
        <div className="flex items-center justify-end gap-3">
          {pwMsg && <span className={`text-[13px] ${pwMsg.ok ? "text-emerald-700" : "text-red-700"}`}>{pwMsg.text}</span>}
          <button
            type="submit"
            disabled={savingPw}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {savingPw ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </div>
  );
}
