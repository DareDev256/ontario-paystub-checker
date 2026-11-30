import { useEffect, useState, type ReactNode } from "react";
import { onNet, downloads } from "./netguard";

/** "Sent from this page: N bytes", with what the counter covers. */
export function NetChip({ children }: { children?: ReactNode }) {
  const [sent, setSent] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => onNet((s) => setSent(s)), []);
  const d = open ? downloads() : null;
  return (
    <div className="netchip-wrap">
      <button type="button" className={`netchip ${sent > 0 ? "warn" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="dot" aria-hidden="true" /> Sent from this page: <b>{sent} bytes</b>
      </button>
      {open && (
        <div className="netpop" role="note">
          <p>This counter wraps the common ways a web page sends data (fetch, XMLHttpRequest, beacons, WebSockets and forms) and adds up what it sends. The site's security policy also blocks connections to any other website, and the site has no analytics.</p>
          {children ?? <p>Your photo is read by a program running inside this browser tab. The only network traffic is this page downloading its own files: {d?.count ?? 0} downloads, from {d?.hosts.join(", ") || "this site"}. Your browser may keep the reader's language file in its storage so the next visit loads faster.</p>}
          {children ? <p>The only network traffic is this page downloading its own files: {d?.count ?? 0} downloads, from {d?.hosts.join(", ") || "this site"}.</p> : null}
        </div>
      )}
    </div>
  );
}
