import { useState } from "react";
import type { WebsiteInstructions } from "../net/api/passport";
import { copyInBrowser } from "./clipboard";
import { DNS_DELAY_HINT, dnsHostShort } from "./passportModel";

/** A Copy button for one value, announcing the result in a polite live region. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [said, setSaid] = useState("");
  async function copy() {
    setSaid((await copyInBrowser(text)) ? `${label} copied.` : `Could not copy. Select the ${label.toLowerCase()} and copy it.`);
  }
  return (
    <>
      <button type="button" className="passport__copy" onClick={() => void copy()} aria-label={`Copy ${label.toLowerCase()}`}>Copy</button>
      <span className="passport__copied" role="status" aria-live="polite">{said}</span>
    </>
  );
}

function Field({ name, value, testId, copy }: { name: string; value: string; testId: string; copy?: string }) {
  return (
    <div className="passport__field">
      <dt>{name}</dt>
      <dd><code data-testid={testId}>{value}</code>{copy && <CopyButton text={value} label={copy} />}</dd>
    </div>
  );
}

/**
 * How to prove the website, for someone who has never edited DNS: the TXT
 * record as labelled fields with Copy buttons, where to add it, the provider
 * Host/Name trap, the DNS delay; or the meta tag and where it goes.
 */
export function WebsiteProof({ token, instructions }: { token: string; instructions: WebsiteInstructions }) {
  const { name, value } = instructions.dnsTxt;
  return (
    <div className="passport__proof" data-testid="passport-proof">
      <p>Your token: <code data-testid="passport-token">{token}</code></p>
      <p>Prove you control the site one of two ways, then press Check.</p>
      <h4 className="passport__proof-title">Option 1: a DNS record (recommended)</h4>
      <p className="panel__hint">
        Where: the DNS settings at the company where you bought your domain (your registrar) or your DNS host. Add a new record:
      </p>
      <dl className="passport__fields">
        <Field name="Type" value="TXT" testId="passport-dns-type" />
        <Field name="Host / Name" value={dnsHostShort(name)} testId="passport-dns-host" copy="Host" />
        <Field name="Value" value={value} testId="passport-dns-value" copy="Value" />
      </dl>
      <p className="panel__hint">
        Most providers add your domain to the host themselves, so enter only <code>{dnsHostShort(name)}</code>. If yours asks for the
        full name, use <code data-testid="passport-dns-name">{name}</code> <CopyButton text={name} label="Full name" />
      </p>
      <p className="panel__hint">{DNS_DELAY_HINT}</p>
      <h4 className="passport__proof-title">Option 2: a tag on your homepage</h4>
      <p className="panel__hint">
        Paste this inside the <code>&lt;head&gt;</code> of your homepage. In a site builder, look for a setting such as "Custom code",
        "Header code" or "Head HTML"; in your own site, edit the homepage file (often <code>index.html</code>).
      </p>
      <p><code data-testid="passport-meta">{instructions.metaTag}</code> <CopyButton text={instructions.metaTag} label="Meta tag" /></p>
    </div>
  );
}
