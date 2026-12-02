"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { Forbidden } from "@/components/forbidden";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { api, unwrap } from "@/lib/api/client";
import { DRAFTS_KEY, newDraftKey } from "@/lib/drafts";
import { canEdit, useCurrentUser } from "@/lib/session";
import { CampaignForm, type CampaignValues } from "../campaign-form";

export function NewCampaign() {
  const me = useCurrentUser();
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const groupId = Number(params.get("group")) || null;
  const editor = canEdit(me.role);
  // Each new campaign gets its own draft, named in the address so a reload (or the Campaigns page's
  // "Continue") opens the same one.
  const draftKey = params.get("draft");
  useEffect(() => {
    if (editor && !draftKey) {
      const next = new URLSearchParams(params.toString());
      next.set("draft", newDraftKey());
      router.replace(`/campaigns/new?${next}`);
    }
  }, [editor, draftKey, params, router]);

  const create = useMutation({
    mutationFn: (values: CampaignValues) =>
      unwrap(api.POST("/api/campaigns", { body: { ...values, draft_key: draftKey } })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: DRAFTS_KEY });
    },
  });

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <Button variant="ghost" size="sm" className="w-fit" asChild>
          <Link href="/campaigns">
            <ArrowLeftIcon data-icon="inline-start" /> Campaigns
          </Link>
        </Button>
        <PageHeader
          title="New campaign"
          description="It's saved as a draft. Nothing is sent until you send a test and press Start."
        />
      </div>
      {editor ? (
        draftKey && (
          <CampaignForm
            // A fresh form for each visit, even when the page is restored from the back stack.
            key={params.toString()}
            initialGroupId={groupId}
            submitLabel="Save draft"
            pending={create.isPending}
            error={create.error?.message}
            draft={{ kind: "campaign", key: draftKey }}
            onSubmit={(values, draft) =>
              create.mutate(values, {
                onSuccess: (c) => {
                  draft.committed();
                  router.push(`/campaigns/${c.id}`);
                },
              })
            }
          />
        )
      ) : (
        <Forbidden title="View only" description="Viewers can see everything but can't make changes." />
      )}
    </div>
  );
}
