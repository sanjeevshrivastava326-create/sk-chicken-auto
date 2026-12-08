import Link from "next/link";
import { Pencil } from "lucide-react";

/** "Edit" next to "Delete": opens the entry's form filled in. */
export function EditLink({ href }: { href: string }) {
  return (
    <Link className="bk-link-button" href={href} scroll>
      <Pencil size={14} aria-hidden="true" /> Edit
    </Link>
  );
}

/** Shown above a form that is editing an entry. */
export function EditingNote({ what, back }: { what: string; back: string }) {
  return (
    <p className="bk-editing" role="status">
      <span>
        Editing this {what}. Saving replaces it; the old one is kept as
        &ldquo;Edited&rdquo; in the history.
      </span>
      <Link href={back}>Cancel edit</Link>
    </p>
  );
}
