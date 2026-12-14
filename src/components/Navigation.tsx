import Link from "next/link";

export default function Navigation() {
  return (
    <nav className="bg-[var(--nav)] flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-gray-200 p-4 dark:border-gray-700">
      <Link 
        href="/" 
        className="font-bold text-xl text-foreground hover:opacity-80 transition-opacity"
      >
        Fantasy Failball
      </Link>
      
      <div className="flex items-center gap-4 sm:gap-6 sm:pr-4">
        <Link 
          href="/rules" 
          className="text-slate-100 hover:opacity-80 transition-colors font-medium"
        >
          Rules
        </Link>
        <Link 
          href="/contact" 
          className="text-slate-100 hover:opacity-80 transition-colors font-medium"
        >
          Contact Us
        </Link>
      </div>
    </nav>
  );
}