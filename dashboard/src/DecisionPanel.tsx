import type { Claim } from "./api";
import { date, money } from "./format";
import { Facts, Money, OutcomeLabel, Panel } from "./ui";

function paymentStatus({ payment, status }: Claim) {
  if (payment)
    return `${money(payment.amount)} paid on ${date(payment.paid_at)}`;
  return status === "awaiting_signoff" ? "Waiting for sign-off" : "Not paid";
}

export function DecisionPanel({ claim }: Readonly<{ claim: Claim }>) {
  const { decision, signoff } = claim;
  if (!decision) {
    return (
      <Panel title="Decision">
        <p>
          {claim.status === "in_progress"
            ? "The agent is working on this claim."
            : "The agent hasn't worked on this claim yet."}
        </p>
      </Panel>
    );
  }
  const approved = decision.outcome === "approve";
  return (
    <Panel title="Decision">
      <p className="verdict">
        <OutcomeLabel outcome={decision.outcome} />
        {approved && <Money amount={decision.payout} />}
      </p>
      <p>{decision.reason}</p>
      <Facts
        facts={[
          ["Policy section", decision.policy_section],
          ["Decided", date(decision.decided_at)],
          ...(approved
            ? [["Payment", paymentStatus(claim)] as [string, string]]
            : []),
          ...(signoff
            ? [
                [
                  "Signed off",
                  `${signoff.handler_name}, ${date(signoff.signed_off_at)}`,
                ] as [string, string],
              ]
            : []),
        ]}
      />
    </Panel>
  );
}
