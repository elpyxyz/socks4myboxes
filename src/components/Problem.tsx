import { Button } from "./Button";

/** Why something is not here, or nothing if `text` is "", with a button to ask for it again. */
export function Problem({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className={text ? "flex flex-wrap items-center gap-x-4 gap-y-2" : "hidden"}>
      <p className="text-bad" role="alert">
        {text}
      </p>
      {text && (
        <Button look="smallQuiet" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
