import Link from "next/link";

export default function Brand({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex min-h-11 shrink-0 items-center gap-2.5 text-lg font-extrabold tracking-tight">
      <span className="brand-mark" aria-hidden="true">f.</span>
      <span>Fantasy Failball</span>
    </Link>
  );
}
