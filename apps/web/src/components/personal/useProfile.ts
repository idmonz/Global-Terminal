import { useEffect, useRef, useState } from "react";
import { defaults, parseProfile, type Profile } from "@/lib/personal";

const key = "global-terminal.investor-profile.v1";
const api = "/api/account/preferences/investor-profile-v1";
function csrf() {
  return (
    document.cookie
      .split("; ")
      .find((v) => v.startsWith("gt_csrf="))
      ?.slice(8) ?? ""
  );
}
const changed = "Session or saved profile changed. Reload before continuing.";

export function useProfile(account: boolean) {
  const [profile, setProfile] = useState(defaults);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [locked, setLocked] = useState(true);
  const saving = useRef(false),
    lifecycle = useRef<AbortController | null>(null);
  const version = useRef(0),
    token = useRef(""),
    previous = useRef<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    const options = { signal: controller.signal, cache: "no-store" as const };
    token.current = csrf();
    function check() {
      if (token.current !== csrf() || Boolean(token.current) !== account) {
        controller.abort();
        setProfile(defaults);
        setLocked(true);
        setError(changed);
        setBusy(false);
      }
    }
    async function load() {
      let value: unknown = defaults;
      if (account) {
        const session = await fetch("/api/account/session", options);
        const data = (await session.json()).data;
        if (
          !session.ok ||
          !token.current ||
          data?.identity?.state !== "authenticated-local-test" ||
          data.runtime_truth?.account_write === false
        )
          throw Error("Local test account required. Account storage is locked.");
        const r = await fetch(api, options);
        if (r.ok) {
          const row = (await r.json()).data;
          version.current = row.version;
          value = row.value;
        } else if (r.status !== 404) throw Error("Account profile unavailable.");
      } else {
        previous.current = localStorage.getItem(key);
        if (previous.current !== null) value = JSON.parse(previous.current);
      }
      check();
      if (controller.signal.aborted) return;
      const p = parseProfile(value);
      setLocked(false);
      if (!p) throw Error("Unsupported profile. Reset to resume.");
      setProfile(p);
    }
    load()
      .catch((e) => {
        if (!controller.signal.aborted) {
          if (e instanceof SyntaxError && !account) setLocked(false);
          setError(
            e instanceof Error && e.name === "Error"
              ? e.message
              : "Profile unavailable. Check storage or reset.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    const watch = window.setInterval(check, 1500);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(watch);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [account]);

  async function save(next: Profile | null) {
    const signal = lifecycle.current?.signal;
    if (
      !signal ||
      signal.aborted ||
      saving.current ||
      busy ||
      locked ||
      (next && (!parseProfile(next) || error))
    )
      return false;
    saving.current = true;
    setBusy(true);
    try {
      if (token.current !== csrf()) throw Error(changed);
      if (account) {
        if (next || version.current) {
          const r = await fetch(api + (next ? "" : "?expected_version=" + version.current), {
            signal,
            method: next ? "PUT" : "DELETE",
            cache: "no-store",
            headers: { "Content-Type": "application/json", "X-CSRF-Token": token.current },
            body: next ? JSON.stringify({ value: next, expected_version: version.current }) : undefined,
          });
          if (!r.ok || token.current !== csrf()) throw Error(changed);
          version.current = next ? (await r.json()).data.version : 0;
        }
      } else {
        const write = () => {
          if (
            signal.aborted ||
            token.current !== csrf() ||
            localStorage.getItem(key) !== previous.current
          )
            throw Error(changed);
          if (next) localStorage.setItem(key, JSON.stringify(next));
          else localStorage.removeItem(key);
          previous.current = next ? JSON.stringify(next) : null;
        };
        if (navigator.locks) await navigator.locks.request(key, write);
        else write();
      }
      if (signal.aborted || token.current !== csrf()) throw Error(changed);
      setProfile(next ?? defaults);
      setError("");
      return true;
    } catch (e) {
      if (signal.aborted) return false;
      if (token.current !== csrf()) setProfile(defaults);
      setError(
        e instanceof Error && e.message === changed
          ? changed
          : "Save failed. Check your storage or account and reload.",
      );
      setLocked(true);
      return false;
    } finally {
      saving.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  return { profile, busy, locked, save, error };
}
