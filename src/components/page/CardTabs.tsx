import { useEffect, useState } from "react";
import { Icon, type IconName } from "../icons/Icon";

export interface CardPlace {
  /** Of the card on the page. Never the name of a page, or the browser would scroll by itself. */
  id: string;
  icon: IconName;
  /** What the tab is called, for screen readers. */
  tab: string;
}

/** On a phone, the way to each card of a long page: their icons in a row at the bottom. */
export function CardTabs({ cards }: { cards: CardPlace[] }) {
  const [current, setCurrent] = useState<string>();
  useEffect(() => {
    const update = () => setCurrent(cardInView(cards));
    update();
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    return () => {
      removeEventListener("scroll", update);
      removeEventListener("resize", update);
    };
  }, [cards]);

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-1 hidden auto-cols-fr grid-flow-col border-t border-border bg-surface-1 pb-[env(safe-area-inset-bottom)] phone:grid"
      aria-label="Cards"
    >
      {cards.map(({ id, icon, tab }) => (
        <button
          key={id}
          type="button"
          className="group grid min-h-(--tabs) cursor-pointer place-items-center border-t-3 border-transparent text-text-muted -outline-offset-4 aria-[current]:border-accent aria-[current]:text-accent"
          aria-label={tab}
          aria-current={id === current || undefined}
          onClick={() => document.getElementById(id)?.scrollIntoView()}
        >
          <Icon name={icon} className="size-6" />
        </button>
      ))}
    </nav>
  );
}

/** The card that you are reading: the last one that begins in the upper third of the screen, or
 * the last of all at the end of the page. Undefined above the first. */
function cardInView(cards: CardPlace[]): string | undefined {
  const atEnd = scrollY > 0 && innerHeight + scrollY >= document.body.scrollHeight - 2;
  if (atEnd) return cards.at(-1)?.id;
  return cards.findLast(({ id }) => {
    const top = document.getElementById(id)?.getBoundingClientRect().top;
    return top !== undefined && top < innerHeight / 3;
  })?.id;
}
