// What you have a box do: the control center leaves it for the box, and the page waits for what
// comes of it.

import { ApiError, call } from "./api";
import type { Action, Command } from "./types";

const ORDER_PROBLEMS = {
  missed: "The box did not answer, so nothing was changed. Look at when it reported last.",
  unknown: "The box took this on, but has not said what came of it. Look again in a minute.",
};

/** Have a box change something, and wait for what comes of it. Fails if the box refuses. */
export async function giveOrder(
  box: number,
  action: Action,
  user: string,
  more: { password?: string; connection?: number } = {},
): Promise<void> {
  needDone(await answerTo("orders/give", { box, action, user, ...more }));
}

/** Have a box run something as root. `code` is one of the second factor, or undefined if it
    still remembers the last. Returns once the box has it. What comes of it is in the details
    after a later report. */
export async function runCommand(box: number, command: string, code?: string): Promise<void> {
  await answerTo("commands/run", { box, command, code });
}

/** End the one that runs now. Fails if the box cannot, which no list of commands says. */
export async function stopCommand(box: number, code?: string): Promise<void> {
  needDone(await answerTo("commands/stop", { box, code }));
}

type OrderAnswer = Pick<Command, "state" | "error">;

/** Post something that is for a box, and wait until the box has answered or is given up on. */
async function answerTo(path: string, data: object): Promise<OrderAnswer> {
  const { id } = (await call(path, data)) as { id: number };
  let answer;
  do {
    await new Promise((resolve) => setTimeout(resolve, 500));
    answer = (await call("orders/state", { id })) as OrderAnswer;
  } while (answer.state === "waiting");
  return answer;
}

function needDone({ state, error }: OrderAnswer) {
  if (state === "failed") throw new ApiError(409, error);
  if (state === "missed") throw new ApiError(504, ORDER_PROBLEMS.missed);
  if (state !== "done") throw new ApiError(504, ORDER_PROBLEMS.unknown);
}
