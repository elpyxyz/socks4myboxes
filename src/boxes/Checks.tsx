/** What to do about a box that has stopped reporting. */
export function Checks({ name }: { name: string }) {
  return (
    <div className="rounded-new-control bg-surface-2 p-4">
      <p className="text-new-body-bold">What to check, in this order</p>
      <ol className="mt-1 grid list-inside list-decimal gap-1 wrap-anywhere">
        <li>Is the machine switched on and online?</li>
        <li>
          Does the proxy run? On the machine,{" "}
          <code className="font-mono text-new-small">./deploy/run.sh</code> in the folder of the
          proxy starts it.
        </li>
        <li>
          Do the{" "}
          <a className="text-accent hover:underline" href="#logs">
            logs
          </a>{" "}
          say that {name} was refused? Then choose New join code on the overview, and join it again.
        </li>
      </ol>
    </div>
  );
}
