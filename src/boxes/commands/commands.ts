import { useCallback, useState } from "react";
import { getOutput, messageOf } from "../../api";
import type { Command } from "../../types";

export const isActive = ({ state }: Command) => state === "waiting" || state === "running";

/** What a command printed, once `show` has asked for it. */
export function useOutput(id: number) {
  const [output, setOutput] = useState<string>();
  const [problem, setProblem] = useState("");

  const show = useCallback(async () => {
    setProblem("");
    try {
      const { output, cut } = await getOutput(id);
      setOutput(cut ? `[Only the end of it]\n${output}` : output);
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, [id]);
  const hide = () => setOutput(undefined);

  return { output, problem, show, hide };
}

/** What came of a command, and the color for it if it did not go well. */
export function outcome({ state, error, exit }: Command): [color: string, more: string] {
  switch (state) {
    case "done":
      return exit
        ? ["text-warn", `Ended with status ${exit}, which usually means that something went wrong`]
        : ["", "Done"];
    case "waiting":
      return ["", "Waiting for the box to pick it up"];
    case "running":
      return ["", "Running"];
    case "failed":
      return ["text-warn", error];
    case "missed":
      return ["text-warn", "Not run: the box did not pick it up in time, so it was dropped"];
    case "unknown":
      return [
        "text-warn",
        "Nobody knows whether it worked: the box picked it up, but did not say what came of it",
      ];
  }
}
