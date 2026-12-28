/** Which drawing in public/systems.svg belongs to a system, by its ID in /etc/os-release. */
export const LOGOS = new Map([
  ["almalinux", "almalinux"],
  ["alpine", "alpinelinux"],
  ["arch", "archlinux"],
  ["centos", "centos"],
  ["debian", "debian"],
  ["fedora", "fedora"],
  ["freebsd", "freebsd"],
  ["gentoo", "gentoo"],
  ["kali", "kalilinux"],
  ["linuxmint", "linuxmint"],
  ["macos", "apple"],
  ["manjaro", "manjaro"],
  ["nixos", "nixos"],
  ["opensuse", "opensuse"],
  ["opensuse-leap", "opensuse"],
  ["opensuse-tumbleweed", "opensuse"],
  ["raspbian", "raspberrypi"],
  ["rhel", "redhat"],
  ["rocky", "rockylinux"],
  ["ubuntu", "ubuntu"],
]);

/** The logo of a system, else of one it is based on, else the penguin of Linux. If the box does
    not know its system, a plain computer. */
export function logoOf(id: string | null, like: string | null): string {
  if (!id) return "unknown";
  const known = [id, ...(like ?? "").split(" ")].find((name) => LOGOS.has(name));
  return LOGOS.get(known ?? "") ?? "linux";
}

interface Props {
  id: string | null;
  like: string | null;
  /** Its size. */
  className?: string;
}

export function SystemIcon({ id, like, className = "size-5" }: Props) {
  return (
    <svg className={`flex-none fill-current ${className}`} aria-hidden="true">
      <use href={`/systems.svg#${logoOf(id, like)}`} />
    </svg>
  );
}
