export type Status = "waiting" | "in_progress" | "awaiting_signoff" | "decided";
export type Outcome = "approve" | "decline" | "refer";

export interface ClaimSummary {
  claim_id: string;
  customer_name: string;
  claim_type: string;
  summary: string;
  submitted_on: string;
  amount_claimed: number;
  status: Status;
  outcome: Outcome | null;
  payout: number | null;
}

export interface Decision {
  outcome: Outcome;
  payout: number;
  reason: string;
  policy_section: string;
  decided_at: string;
}

export interface Claim {
  claim_id: string;
  policy_id: string;
  customer_id: string;
  claim_type: string;
  submitted_on: string;
  incident_date: string;
  incident_location: string;
  summary: string;
  story: string;
  items: { description: string; category: string; amount: number }[];
  amount_claimed: number;
  documents: { name: string; type: string; content: string }[];
  status: Status;
  decision: Decision | null;
  signoff: {
    handler_id: string;
    handler_name: string;
    signed_off_at: string;
  } | null;
  payment: { amount: number; paid_at: string } | null;
}

export interface Policy {
  policy_id: string;
  plan: {
    name: string;
    trip_cancellation_max: number;
    trip_delay_waiting_hours: number;
    trip_delay_max: number;
    baggage_delay_waiting_hours: number;
    baggage_delay_max: number;
    baggage_max: number;
    per_item_limit: number;
    passport_max: number;
    emergency_medical_max: number;
    deductible: number;
  };
  add_ons: { add_on: string; name: string; effect: string }[];
  purchased_on: string;
  trip: {
    destination: string;
    departs_on: string;
    returns_on: string;
    trip_cost: number;
  };
  travelers: string[];
}

export interface Customer {
  name: string;
  email: string;
  phone: string;
  date_of_birth: string;
  address: { street: string; city: string; state: string; zip: string };
  customer_since: string;
}

export interface PreviousClaim {
  claim_id: string;
  filed_on: string;
  claim_type: string;
  summary: string;
  outcome: string;
  amount_paid: number;
}

export interface Step {
  step_id: number;
  kind: "message" | "tool_call" | "tool_result";
  name: string;
  content: string;
  created_at: string;
}

export interface Handler {
  handler_id: string;
  name: string;
  role: string;
}

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(response.statusText);
  return response.json();
}

export const listClaims = async () =>
  (await getJson("/api/claims")) as ClaimSummary[];

export const getClaim = async (claimId: string) =>
  (await getJson(`/api/claims/${claimId}`)) as Claim;

export const getPolicy = async (policyId: string) =>
  (await getJson(`/api/policies/${policyId}`)) as Policy;

export const getCustomer = async (customerId: string) =>
  (await getJson(`/api/customers/${customerId}`)) as Customer;

export const getClaimHistory = async (customerId: string) =>
  (await getJson(`/api/customers/${customerId}/claims`)) as PreviousClaim[];

export const listSteps = async (claimId: string) =>
  (await getJson(`/api/claims/${claimId}/steps`)) as Step[];

export const listHandlers = async () =>
  (await getJson("/api/handlers")) as Handler[];

export const getInstructions = async () =>
  (await getJson("/api/instructions")) as { text: string };

export async function signOff(claimId: string, handlerId: string) {
  const response = await fetch(`/api/claims/${claimId}/signoff`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ handler_id: handlerId }),
  });
  if (!response.ok) throw new Error(response.statusText);
}
