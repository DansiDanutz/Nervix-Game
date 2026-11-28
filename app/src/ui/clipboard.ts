/** Copying a short piece of text for the user, with a fallback for browsers without the async clipboard. */

export interface CopyDeps {
  readonly clipboard: { writeText(text: string): Promise<void> } | undefined;
  /** Selects and copies the text some other way; true when it worked. */
  readonly fallback: (text: string) => boolean;
}

/** True when the text reached the clipboard by either route. */
export async function copyText(text: string, deps: CopyDeps): Promise<boolean> {
  if (deps.clipboard) {
    try {
      await deps.clipboard.writeText(text);
      return true;
    } catch {
      // Permission refused or not a secure context: try the selection route below.
    }
  }
  return deps.fallback(text);
}

/** The browser's selection route: a hidden, read-only textarea, selected and copied. */
export function selectionCopy(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

/** Copies through the browser (navigator.clipboard, else the selection route). */
export const copyInBrowser = (text: string) =>
  copyText(text, { clipboard: typeof navigator === "undefined" ? undefined : navigator.clipboard, fallback: selectionCopy });
