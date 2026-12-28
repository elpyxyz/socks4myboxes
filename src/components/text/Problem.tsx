import { Button } from "../form/Button";

interface Props {
  /** Why it is not here, or "". */
  text: string;
  /** Whether there is nothing to show yet. */
  loading: boolean;
  /** Asks for it again. */
  onRetry: () => void;
}

/** In place of something from the server that is on its way, or that did not come. */
export function Problem({ text, loading, onRetry }: Props) {
  return (
    <>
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
      {loading && !text && <p>Loading</p>}
    </>
  );
}
