import { getClaim } from "./api";
import {
  CustomerPanel,
  DocumentsPanel,
  HistoryPanel,
  ItemsPanel,
  PolicyPanel,
} from "./ClaimRecords";
import { DecisionPanel } from "./DecisionPanel";
import { date, label } from "./format";
import { SignOffPanel } from "./SignOffPanel";
import { StepsPanel } from "./StepsPanel";
import { Notice, Panel, StatusChip } from "./ui";
import { useData } from "./useData";

export function ClaimPage({ claimId }: Readonly<{ claimId: string }>) {
  const { data: claim, failed, reload } = useData(getClaim, claimId, true);
  if (!claim) return <Notice failed={failed} />;

  return (
    <>
      <a href="#/">Back to the queue</a>
      <header className="claim-header">
        <h1>{claim.summary}</h1>
        <StatusChip status={claim.status} />
      </header>
      <p className="meta">
        <span className="code">{claim.claim_id}</span>
        <span>{label(claim.claim_type)}</span>
        <span>
          {claim.incident_location}, {date(claim.incident_date)}
        </span>
        <span>Submitted {date(claim.submitted_on)}</span>
      </p>
      <div className="columns">
        <div>
          <DecisionPanel claim={claim} />
          {claim.status === "awaiting_signoff" && (
            <SignOffPanel claim={claim} onSignedOff={reload} />
          )}
          {claim.status !== "waiting" && <StepsPanel claimId={claimId} />}
          <Panel title="The customer's story">
            <p>{claim.story}</p>
          </Panel>
          <ItemsPanel claim={claim} />
          <DocumentsPanel claim={claim} />
        </div>
        <div>
          <PolicyPanel policyId={claim.policy_id} />
          <CustomerPanel customerId={claim.customer_id} />
          <HistoryPanel customerId={claim.customer_id} />
        </div>
      </div>
    </>
  );
}
