import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../views/icons';

const COPIED_FLASH_MS = 1500;

/**
 * The "Will insert" block: exactly the text Insert will write, with a copy button.
 *
 * @param props.text   The snippet.
 * @param props.onCopy Asks the host to put it on the clipboard.
 * @returns            The section element.
 */
export function Preview({ text, onCopy }: { text: string; onCopy: (text: string) => void }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = () => {
    onCopy(text);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_FLASH_MS);
  };

  return (
    <section class="section">
      <div class="section-heading">
        <h2 class="section-title">Will insert</h2>
        <button
          type="button"
          class="icon-button"
          aria-label={copied ? 'Copied' : 'Copy snippet'}
          title={copied ? 'Copied' : 'Copy snippet'}
          onClick={copy}
        >
          <Icon name={copied ? 'check' : 'copy'} />
        </button>
      </div>
      <pre class="preview" aria-label="YAML that will be inserted">{text}</pre>
    </section>
  );
}
