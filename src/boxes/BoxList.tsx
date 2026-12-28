import type { Box, Center } from "../types";
import { Button, ButtonLink } from "../components/form/Button";
import { Detail } from "../components/text/Detail";
import { SystemIcon } from "../components/icons/SystemIcon";
import { placeOf } from "../places";
import { Checks } from "./Checks";
import { FIGURES, SYSTEM_FACTS, statusOf } from "./status";

interface Props {
  center: Center;
  onNewCode: (box: Box) => void;
  onRemove: (box: Box) => void;
}

export function BoxList({ center: { boxes, now }, onNewCode, onRemove }: Props) {
  return (
    <ul>
      {boxes.map((box) => (
        <Row
          key={box.id}
          box={box}
          now={now}
          onNewCode={() => onNewCode(box)}
          onRemove={() => onRemove(box)}
        />
      ))}
    </ul>
  );
}

interface RowProps {
  box: Box;
  now: number;
  onNewCode: () => void;
  onRemove: () => void;
}

function Row({ box, now, onNewCode, onRemove }: RowProps) {
  const { id, name, report } = box;
  const system = report?.system;
  const { state, dot, color, is, about } = statusOf(box, now);
  return (
    <li className="flex items-start gap-6 border-t border-border py-5 last:pb-0 mobile:flex-col mobile:gap-4">
      <div className="grid min-w-0 flex-1 gap-3">
        <div>
          <h3 className="text-new-large-bold wrap-anywhere">
            <span className={`mr-2 inline-block size-2.5 rounded-full ${dot}`} />
            <a className="hover:underline" href={placeOf(id)}>
              {name}
            </a>{" "}
            <span className={`font-normal ${color}`}>{is}</span>
          </h3>
          <p className="text-text-muted">{about}</p>
        </div>
        {state === "working" && report && (
          <dl className="grid max-w-[44rem] grid-cols-4 gap-x-6 gap-y-3 phone:grid-cols-2">
            {FIGURES.map(({ title, value }) => (
              <Detail key={title} name={title}>
                {value(report, now)}
              </Detail>
            ))}
            {system &&
              SYSTEM_FACTS.map(({ title, value, logo }) => (
                <Detail key={title} name={title} className={logo ? "col-span-2" : ""}>
                  {logo && (
                    <SystemIcon
                      id={system.os_id}
                      like={system.os_like}
                      className="mr-2 inline-block size-5 align-[-0.25rem]"
                    />
                  )}
                  {value(system, now) ?? "Not known"}
                </Detail>
              ))}
          </dl>
        )}
        {state === "silent" && <Checks name={name} />}
      </div>
      <div className="flex flex-none flex-wrap justify-end gap-2 mobile:justify-start">
        {state !== "waiting" && (
          <ButtonLink look="small" aria-label={`Open ${name}`} href={placeOf(id)}>
            <span className="max-w-40 truncate">Open {name}</span>
          </ButtonLink>
        )}
        {state !== "working" && (
          <Button look="small" aria-label={`New join code for ${name}`} onClick={onNewCode}>
            New join code
          </Button>
        )}
        <Button look="smallDanger" aria-label={`Remove ${name}`} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  );
}
