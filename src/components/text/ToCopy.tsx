import { useState } from "react";
import { copyText } from "../../clipboard";
import { Button } from "../form/Button";
import { Icon } from "../icons/Icon";

/** A command to run elsewhere, in full. */
export function ToCopy({ text }: { text: string }) {
  return (
    <div className="grid justify-items-end gap-3 rounded-new-control bg-surface-2 p-4">
      <pre className="max-h-52 w-full overflow-y-auto font-sans whitespace-pre-wrap wrap-anywhere">
        {text}
      </pre>
      <CopyButton text={text} />
    </div>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState("");
  return (
    <Button
      look="smallQuiet"
      onClick={async () => setCopied((await copyText(text)) ? "Copied" : "Not copied")}
    >
      <Icon name="copy" className="size-4" />
      <span aria-live="polite">{copied || "Copy"}</span>
    </Button>
  );
}
