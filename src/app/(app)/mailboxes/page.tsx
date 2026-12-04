import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { MailboxesView } from "./mailboxes-view";

export const metadata: Metadata = { title: "Mailboxes" };

export default function MailboxesPage() {
  // The page reads the address (?google=connected after Connect with Google).
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <MailboxesView />
    </Suspense>
  );
}
