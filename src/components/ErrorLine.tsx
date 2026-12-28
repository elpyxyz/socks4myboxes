/** Why something that you asked for did not happen, or nothing if `text` is "". */
export function ErrorLine({ text }: { text: string }) {
  return (
    <p className="text-bad empty:hidden" role="alert">
      {text}
    </p>
  );
}
