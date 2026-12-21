import { type Claim, getClaimHistory, getCustomer, getPolicy } from "./api";
import { date, label, money } from "./format";
import { Facts, Money, Notice, Panel } from "./ui";
import { useData } from "./useData";

export function ItemsPanel({ claim }: Readonly<{ claim: Claim }>) {
  return (
    <Panel title="Items claimed">
      <table>
        <tbody>
          {claim.items.map((item) => (
            <tr key={item.description}>
              <td>
                {item.description}
                <small>{label(item.category)}</small>
              </td>
              <td className="number">{money(item.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total claimed</th>
            <td className="number">{money(claim.amount_claimed)}</td>
          </tr>
        </tfoot>
      </table>
    </Panel>
  );
}

export function DocumentsPanel({ claim }: Readonly<{ claim: Claim }>) {
  return (
    <Panel title="Documents">
      {claim.documents.map((document) => (
        <article key={document.name}>
          <h3>{document.name}</h3>
          <p>{document.content}</p>
        </article>
      ))}
    </Panel>
  );
}

export function PolicyPanel({ policyId }: Readonly<{ policyId: string }>) {
  const { data: policy, failed } = useData(getPolicy, policyId, false);
  if (!policy) return <Notice failed={failed} />;
  const { plan, trip } = policy;
  const addOns = policy.add_ons.map((a) => a.name).join(", ");
  return (
    <Panel title="Policy">
      <Facts
        facts={[
          ["Policy number", <span className="code">{policy.policy_id}</span>],
          ["Plan", plan.name],
          ["Add-ons", addOns || "None"],
          ["Purchased", date(policy.purchased_on)],
          ["Destination", trip.destination],
          ["Trip", `${date(trip.departs_on)} to ${date(trip.returns_on)}`],
          ["Trip cost", <Money amount={trip.trip_cost} />],
          ["Travelers", policy.travelers.join(", ")],
        ]}
      />
      <h3>Limits</h3>
      <Facts
        facts={[
          ["Trip cancellation", <Money amount={plan.trip_cancellation_max} />],
          [
            `Trip delay, after ${plan.trip_delay_waiting_hours.toString()} hours`,
            <Money amount={plan.trip_delay_max} />,
          ],
          [
            `Baggage delay, after ${plan.baggage_delay_waiting_hours.toString()} hours`,
            <Money amount={plan.baggage_delay_max} />,
          ],
          ["Baggage", <Money amount={plan.baggage_max} />],
          ["Per item", <Money amount={plan.per_item_limit} />],
          ["Passport", <Money amount={plan.passport_max} />],
          ["Emergency medical", <Money amount={plan.emergency_medical_max} />],
          ["Deductible", <Money amount={plan.deductible} />],
        ]}
      />
    </Panel>
  );
}

export function CustomerPanel({
  customerId,
}: Readonly<{ customerId: string }>) {
  const { data: customer, failed } = useData(getCustomer, customerId, false);
  if (!customer) return <Notice failed={failed} />;
  const { street, city, state, zip } = customer.address;
  return (
    <Panel title="Customer">
      <Facts
        facts={[
          ["Name", customer.name],
          ["Email", customer.email],
          ["Phone", customer.phone],
          ["Address", `${street}, ${city}, ${state} ${zip}`],
          ["Date of birth", date(customer.date_of_birth)],
          ["Customer since", date(customer.customer_since)],
        ]}
      />
    </Panel>
  );
}

export function HistoryPanel({ customerId }: Readonly<{ customerId: string }>) {
  const { data: history, failed } = useData(getClaimHistory, customerId, false);
  if (!history) return <Notice failed={failed} />;
  return (
    <Panel title="Claim history">
      {history.length === 0 && <p>No earlier claims.</p>}
      {history.map((claim) => (
        <article key={claim.claim_id}>
          <h3>{claim.summary}</h3>
          <p>
            <span className="code">{claim.claim_id}</span>, filed{" "}
            {date(claim.filed_on)}. {label(claim.outcome)},{" "}
            {money(claim.amount_paid)} paid.
          </p>
        </article>
      ))}
    </Panel>
  );
}
