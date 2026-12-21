import { type ClaimSummary, type Status, listClaims } from "./api";
import { STATUS_LABELS, date, label, money } from "./format";
import { Notice, OutcomeLabel, StatusChip } from "./ui";
import { useData } from "./useData";

const STATUSES = Object.keys(STATUS_LABELS) as Status[];

function Row({ claim }: Readonly<{ claim: ClaimSummary }>) {
  return (
    <tr>
      <td className="code">
        <a href={`#/claims/${claim.claim_id}`}>{claim.claim_id}</a>
      </td>
      <td>{claim.customer_name}</td>
      <td>
        {claim.summary}
        <small>{label(claim.claim_type)}</small>
      </td>
      <td className="nowrap">{date(claim.submitted_on)}</td>
      <td className="number">{money(claim.amount_claimed)}</td>
      <td>
        <StatusChip status={claim.status} />
      </td>
      <td>{claim.outcome && <OutcomeLabel outcome={claim.outcome} />}</td>
      <td className="number">{claim.payout ? money(claim.payout) : ""}</td>
    </tr>
  );
}

export function Queue() {
  const { data: claims, failed } = useData(listClaims, "", true);
  if (!claims) return <Notice failed={failed} />;

  return (
    <>
      <h1>Claims queue</h1>
      <ul className="counts" aria-label="Claims by status">
        {STATUSES.map((status) => (
          <li key={status} className={status}>
            <strong>{claims.filter((c) => c.status === status).length}</strong>
            {STATUS_LABELS[status]}
          </li>
        ))}
      </ul>
      <div className="panel table">
        <table>
          <thead>
            <tr>
              <th>Claim</th>
              <th>Customer</th>
              <th>What happened</th>
              <th>Submitted</th>
              <th className="number">Claimed</th>
              <th>Status</th>
              <th>Decision</th>
              <th className="number">Payout</th>
            </tr>
          </thead>
          <tbody>
            {claims.map((claim) => (
              <Row key={claim.claim_id} claim={claim} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
