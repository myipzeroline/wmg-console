"use client";

import { UserPlus } from "lucide-react";
import { useState, useTransition } from "react";
import { useConfirm } from "@/components/admin/confirm";
import { ReferrerPicker } from "@/components/admin/referrer-search";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { setMemberReferrerAction } from "@/server/actions/members";

/**
 * "Add referrer" on the page of a member who signed up without one: staff find the member the customer names,
 * confirm with a reason, and the referrer is set for good (it can't be changed afterwards).
 */
export function SetReferrer({ userId, member }: { userId: number; member: string }) {
  const { t } = useI18n();
  const r = t.admin.people.member.referrer;
  const toast = useToast();
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="secondary" size="sm" loading={pending} onClick={() => setOpen(true)}>
        <UserPlus className="size-4" aria-hidden="true" />
        {r.add}
      </Button>
      <ReferrerPicker
        open={open}
        onClose={() => setOpen(false)}
        title={r.title}
        description={r.text}
        excludeId={userId}
        onPick={async (picked) => {
          setOpen(false);
          const answer = await ask({
            title: r.confirmTitle,
            details: [
              [r.member, member],
              [r.referrer, `${picked.name || "-"} (${picked.phone ?? picked.refCode})`],
            ],
            note: r.confirmNote,
            input: { label: r.reason, required: true, placeholder: r.reasonHint },
            confirmLabel: r.confirm,
          });
          if (!answer.ok) return;
          start(async () => {
            const res = await setMemberReferrerAction(userId, picked.id, answer.text);
            if (res.ok) toast.success(res.message ?? r.confirm);
            else toast.error(res.error);
          });
        }}
      />
    </>
  );
}
