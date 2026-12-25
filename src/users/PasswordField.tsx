import { useRef, useState } from "react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { TextField } from "../components/TextField";

/** What a username and a password have in common as fields. */
export const LOGIN_FIELD = {
  autoComplete: "off",
  autoCapitalize: "none",
  spellCheck: false,
  maxLength: 255,
  required: true,
};

/** A new password, readable so that it can be copied into a program. */
export function PasswordField() {
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState("");
  const field = () => box.current!.querySelector("input")!;

  async function copy() {
    if (!field().value) return;
    try {
      // Browsers offer the clipboard only over HTTPS and on localhost.
      await navigator.clipboard.writeText(field().value);
      setCopied("Copied");
    } catch {
      setCopied("Not copied");
    }
  }

  return (
    <div ref={box} className="grid gap-4">
      <TextField
        label="Password"
        name="password"
        {...LOGIN_FIELD}
        onChange={() => setCopied("")}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          look="small"
          onClick={() => {
            field().value = randomPassword();
            setCopied("");
          }}
        >
          Generate password
        </Button>
        <Button look="small" onClick={copy}>
          <Icon name="copy" className="size-4" />
          <span aria-live="polite">{copied || "Copy password"}</span>
        </Button>
      </div>
    </div>
  );
}

/** 120 random bits as letters and digits only, so that any program or URL takes them. */
export function randomPassword(): string {
  const random = crypto.getRandomValues(new Uint8Array(15));
  return btoa(String.fromCharCode(...random))
    .replaceAll("+", "x")
    .replaceAll("/", "y");
}
