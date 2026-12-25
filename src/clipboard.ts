/** Copy `text`, and tell whether that worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    // Browsers offer the clipboard only over HTTPS and on localhost.
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
