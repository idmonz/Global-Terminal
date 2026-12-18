import { useEffect, useState } from "react";
import type { Spec } from "./model";

const prefix = "orbit.recovery.v1.";
const day = 86400000;
const utf = new TextEncoder();
type Snapshot = { id: string; spec: Spec; expires: number };
type Vault = () => Promise<CryptoKey>;

// Each manual checkpoint gets a separate key in storage. Never overwrite a sibling tab.
async function read(key: CryptoKey, base: string) {
  const records: Snapshot[] = [];
  for (const id of Object.keys(localStorage).filter((v) => v.startsWith(prefix))) {
    const expires = Number(id.split(".").at(-1));
    if (!Number.isFinite(expires) || expires <= Date.now()) {
      localStorage.removeItem(id);
      continue;
    }
    try {
      const raw = localStorage.getItem(id);
      if (!raw || raw.length > 96000) continue;
      const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0,12), additionalData: utf.encode(id + "/" + base) },
        key, bytes.slice(12)
      );
      records.push({ id, expires, spec: JSON.parse(new TextDecoder().decode(plain)) });
    } catch {
      // Tampered ciphertext, another guest or another base version.
    }
  }
  return records.sort((a,b) => b.expires - a.expires);
}

export function Recovery({ vault, draft, base, issue, disabled, recover }: {
  vault: Vault; draft: Spec; base: string; issue: string; disabled: boolean; recover: (spec: Spec) => void;
}) {
  const [copies, update] = useState<Snapshot[]>([]);
  const [message, notice] = useState("");
  const [count, refresh] = useState(0);
  useEffect(() => {
    let current = true;
    const reload = () => refresh((v) => v+1);
    vault().then((key) => read(key,base)).then((items) => {
      if (current) update(items);
    }).catch(() => { if (current) notice("Recovery storage unavailable"); });
    window.addEventListener("storage",reload);
    return () => { current = false; window.removeEventListener("storage",reload); };
  },[base,vault,count]);
  async function checkpoint() {
    try {
      if (copies.length >= 8) throw Error();
      const id = prefix + crypto.randomUUID() + "." + (Date.now() + day);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: utf.encode(id + "/" + base) },
        await vault(), utf.encode(JSON.stringify(draft))
      );
      if (bytes.byteLength > 64000) throw Error();
      localStorage.setItem(id,btoa(String.fromCharCode(...iv,...new Uint8Array(bytes))));
      refresh((v) => v+1);
      notice("Encrypted checkpoint saved · keep this browser session");
    } catch {
      notice("Checkpoint failed · check quota or export JSON");
    }
  }
  return <>
    {issue && <button disabled={disabled} onClick={checkpoint}>Keep encrypted copy · 24h</button>}
    {message && <small role="status">{message}</small>}
    {copies.map(({id,spec,expires}) => <div key={id} className="row wrap">
      <small>{spec.title} · {new Date(expires).toISOString().slice(0,16)} UTC</small>
      <button disabled={disabled} onClick={() => {
        if (Date.now() < expires) recover(spec);
        else refresh((v)=>v+1);
      }}>Recover as copy</button>
      <button onClick={() => {
        localStorage.removeItem(id); refresh((v)=>v+1); notice("");
      }}>Forget copy</button>
    </div>)}
  </>;
}
