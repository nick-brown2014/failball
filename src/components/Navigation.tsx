import Link from "next/link";
import Brand from "./Brand";

export default function Navigation() {
  return (
    <nav className="shell-topbar w-full" aria-label="Main navigation">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-8">
        <Brand href="/" />
        <div className="flex items-center gap-5 text-sm font-medium sm:gap-8">
          <Link href="/rules" className="inline-flex min-h-11 items-center">Rules</Link>
          <Link href="/contact" className="inline-flex min-h-11 items-center">Contact Us</Link>
        </div>
      </div>
    </nav>
  );
}