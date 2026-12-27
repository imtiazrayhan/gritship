import { useState } from 'react';

/** A command for Terminal, with a button that copies it. */
export function Command({ text }: { text: string }) {
  // The words that were copied. Another command can stand here after that.
  const [copied, setCopied] = useState<string | null>(null);
  const copy = () => {
    // When copying fails, the command can still be selected by hand.
    void navigator.clipboard.writeText(text).then(
      () => setCopied(text),
      () => setCopied(null),
    );
  };
  return (
    <div className="command">
      <code>{text}</code>
      <button type="button" className="button" onClick={copy}>
        {copied === text ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}
