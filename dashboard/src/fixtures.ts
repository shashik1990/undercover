import { vi } from "vitest";
import type {
  Claim,
  ClaimSummary,
  Customer,
  Policy,
  PreviousClaim,
  Step,
} from "./api";

export const claim: Claim = {
  claim_id: "CLM-1001",
  policy_id: "POL-2001",
  customer_id: "CUS-3001",
  claim_type: "trip_delay",
  submitted_on: "2026-06-24",
  incident_date: "2026-06-18",
  incident_location: "Rome, Italy",
  summary: "Flight home canceled",
  story: "My flight home from Rome was canceled.",
  items: [
    { description: "Airport hotel", category: "accommodation", amount: 245 },
    { description: "Dinner", category: "meals", amount: 95 },
  ],
  amount_claimed: 340,
  documents: [
    { name: "Hotel receipt", type: "receipt", content: "Total paid: $245.00." },
  ],
  status: "waiting",
  decision: null,
  signoff: null,
  payment: null,
};

export const approval = {
  outcome: "approve" as const,
  payout: 1500,
  reason: "The delay is covered. The receipts support it.",
  policy_section: "3. Trip Delay",
  decided_at: "2026-12-22T12:00:00+00:00",
};

export function summaryOf(details: Partial<ClaimSummary>): ClaimSummary {
  return {
    claim_id: "CLM-1001",
    customer_name: "Maya Patel",
    claim_type: "trip_delay",
    summary: "Flight home canceled",
    submitted_on: "2026-06-24",
    amount_claimed: 340,
    status: "waiting",
    outcome: null,
    payout: null,
    ...details,
  };
}

export function stepOf(
  step_id: number,
  kind: Step["kind"],
  name: string,
  content: string,
): Step {
  const created_at = "2026-12-22T12:00:00+00:00";
  return { step_id, kind, name, content, created_at };
}

const policy: Policy = {
  policy_id: "POL-2001",
  plan: {
    name: "UnderCover Premium",
    trip_cancellation_max: 5000,
    trip_delay_waiting_hours: 6,
    trip_delay_max: 800,
    baggage_delay_waiting_hours: 12,
    baggage_delay_max: 300,
    baggage_max: 1500,
    per_item_limit: 300,
    passport_max: 250,
    emergency_medical_max: 100000,
    deductible: 50,
  },
  add_ons: [],
  purchased_on: "2026-04-22",
  trip: {
    destination: "Rome, Italy",
    departs_on: "2026-06-10",
    returns_on: "2026-06-18",
    trip_cost: 3100,
  },
  travelers: ["Maya Patel"],
};

const customer: Customer = {
  name: "Maya Patel",
  email: "maya.patel@example.com",
  phone: "+1 201 555 0143",
  date_of_birth: "1988-03-14",
  address: {
    street: "48 Wayne Street",
    city: "Jersey City",
    state: "NJ",
    zip: "07302",
  },
  customer_since: "2023-04-11",
};

const history: PreviousClaim[] = [
  {
    claim_id: "CLM-0412",
    filed_on: "2024-08-19",
    claim_type: "baggage_delay",
    summary: "Checked bag arrived late",
    outcome: "approved",
    amount_paid: 140,
  },
];

/** Stands in for the backend, and answers with the records it is given. */
export function stubBackend(records: Record<string, unknown>) {
  const all: Record<string, unknown> = {
    "/api/policies/POL-2001": policy,
    "/api/customers/CUS-3001": customer,
    "/api/customers/CUS-3001/claims": history,
    "/api/claims/CLM-1001/steps": [],
    "/api/handlers": [
      { handler_id: "HND-01", name: "Dana Whitfield", role: "Senior" },
      { handler_id: "HND-02", name: "Marcus Oyelaran", role: "Handler" },
    ],
    ...records,
  };
  const fetch = vi.fn((path: string, options?: RequestInit) => {
    const key = options?.method ? `${options.method} ${path}` : path;
    return Promise.resolve(
      key in all
        ? Response.json(all[key])
        : new Response("{}", { status: 404 }),
    );
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
