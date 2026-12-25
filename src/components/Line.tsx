interface Props {
  color?: string;
  what: string;
  more: string;
  when: string;
}

/** Something that happened, in a list of such. */
export function Line({ color = "", what, more, when }: Props) {
  return (
    <li className="flex gap-4 py-2.5">
      <div className="min-w-0 grow">
        <p className={`wrap-anywhere ${color}`}>{what}</p>
        <p className="wrap-anywhere text-new-small text-text-muted">{more}</p>
      </div>
      <time className="max-w-32 flex-none text-right text-new-small text-text-muted">{when}</time>
    </li>
  );
}
