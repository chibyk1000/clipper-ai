import Link from "next/link";
import { Scissors } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-6 text-center text-zinc-100">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#53FC18] text-zinc-950">
        <Scissors className="h-5 w-5 stroke-[2.5]" />
      </span>
      <h1 className="mt-5 text-2xl font-bold text-white">Page not found</h1>
      <p className="mt-2 max-w-sm text-sm text-zinc-400">
        That clip, project, or share link doesn&apos;t exist or was removed.
      </p>
      <Link
        href="/dashboard"
        className="mt-6 rounded-xl bg-[#53FC18] px-5 py-2.5 text-sm font-bold text-zinc-950 transition hover:brightness-110"
      >
        Back to Studio
      </Link>
    </div>
  );
}
