export const JURISDICTIONS = [
  "Local",
  "County",
  "State",
  "Unclassified",
] as const;
export type Jurisdiction = (typeof JURISDICTIONS)[number];
export const POLICY_TYPES = [
  "Planning",
  "Zoning",
  "Permitting",
  "Building Code",
  "Financial Subsidies",
  "Fair Housing",
  "Land Use",
  "Housing Development",
  "Affordable Housing",
  "Funding",
  "Tenant Protections",
  "Other",
] as const;
export type PolicyType = (typeof POLICY_TYPES)[number];
/** Keep older saved classifications usable without rewriting their source records. */
export function canonicalPolicyType(value: unknown): PolicyType | undefined {
  if (value === "Housing Planning") return "Planning";
  if (value === "Building Standards") return "Building Code";
  return POLICY_TYPES.includes(value as PolicyType)
    ? (value as PolicyType)
    : undefined;
}
export type Classification = {
  jurisdiction: Jurisdiction;
  policyTypes: PolicyType[];
  classificationReviewed: boolean;
};
type Source = {
  title: string;
  text?: string;
  source?: string;
  sourceUrl?: string;
  sourceText?: string;
  demo?: boolean;
};
export function suggestClassification(source: Source): Classification {
  const heading = `${source.title}\n${(source.text || source.sourceText || "").slice(0, 1800)}`;
  let host = "";
  try {
    const url = new URL(source.source || source.sourceUrl || "");
    if (url.protocol === "https:" && !url.username && !url.password)
      host = url.hostname;
  } catch {
    /* Unknown source stays unclassified. */
  }
  const domain = (name: string) => host === name || host.endsWith(`.${name}`);
  let jurisdiction: Jurisdiction = "Unclassified";
  if (!source.demo) {
    if (
      /^(?:(?:California\s+)?(?:Assembly|Senate)\s+Bill|AB|SB)\s*(?:No\.?\s*)?\d+\b/i.test(
        source.title.trim(),
      ) ||
      /^\s*CALIFORNIA LEGISLATURE\b/im.test(heading) ||
      ["leginfo.legislature.ca.gov", "hcd.ca.gov", "bsc.ca.gov"].some(domain)
    )
      jurisdiction = "State";
    else if (
      domain("bakersfieldcity.us") &&
      /\b(?:Bakersfield Municipal Code|City of Bakersfield)\b/i.test(heading)
    )
      jurisdiction = "Local";
    else if (
      (domain("kerncounty.com") || domain("kerncounty.ca.gov")) &&
      /\b(?:Kern County|County of Kern)\b/i.test(heading)
    )
      jurisdiction = "County";
  }
  // Topic suggestions use the title and explicit headings, not incidental mentions throughout a law.
  const topics = `${source.title}\n${(source.text || source.sourceText || "")
    .split("\n")
    .filter((line) => /^\s*(?:CHAPTER|TITLE|SECTION|\d+\.\d+\.\d+)/i.test(line))
    .slice(0, 35)
    .join("\n")}`;
  const rules: [PolicyType, RegExp][] = [
    [
      "Planning",
      /\b(?:planning|housing\s+(?:element|plans?)|general\s+plan|RHNA)\b/i,
    ],
    ["Zoning", /\b(?:zoning|R-[123]\s+zone|rezon(?:e|ing))\b/i],
    ["Permitting", /\bpermit(?:ting|s)?\b/i],
    [
      "Building Code",
      /\b(?:(?:building|residential)\s+codes?|building\s+standards|construction\s+standards)\b/i,
    ],
    [
      "Financial Subsidies",
      /\b(?:subsid(?:y|ies)|(?:housing|rental|down[ -]?payment)\s+assistance|housing\s+vouchers?|(?:housing\s+)?tax\s+credits?)\b/i,
    ],
    [
      "Fair Housing",
      /\b(?:fair\s+housing|housing\s+discrimination|reasonable\s+accommodations?|affirmatively\s+furthering)\b/i,
    ],
    ["Land Use", /\bland[ -]use\b/i],
    ["Housing Development", /\b(?:housing|residential)\s+development\b/i],
    ["Affordable Housing", /\baffordable\s+housing\b/i],
    ["Funding", /\b(?:funding|grants?|appropriation)\b/i],
    [
      "Tenant Protections",
      /\b(?:tenant\s+protection|eviction|rent\s+(?:control|stabilization))s?\b/i,
    ],
  ];
  return {
    jurisdiction,
    policyTypes: rules
      .filter(([, pattern]) => pattern.test(topics))
      .map(([type]) => type),
    classificationReviewed: false,
  };
}
export function classificationOf(
  policy: Source & {
    jurisdiction?: string;
    policyTypes?: unknown;
    classificationReviewed?: boolean;
    policyTypesJson?: string;
  },
): Classification {
  let types: unknown = policy.policyTypes;
  if (!types && policy.policyTypesJson) {
    try {
      types = JSON.parse(policy.policyTypesJson);
    } catch {
      types = [];
    }
  }
  const suggested = suggestClassification(policy);
  return {
    jurisdiction: JURISDICTIONS.includes(policy.jurisdiction as Jurisdiction)
      ? (policy.jurisdiction as Jurisdiction)
      : suggested.jurisdiction,
    policyTypes: Array.isArray(types)
      ? [
          ...new Set(
            types.flatMap((type) => {
              const canonical = canonicalPolicyType(type);
              return canonical ? [canonical] : [];
            }),
          ),
        ]
      : suggested.policyTypes,
    classificationReviewed: policy.classificationReviewed === true,
  };
}
export function matchesPolicyFilters(
  policy: Source & {
    jurisdiction?: string;
    policyTypes?: unknown;
    classificationReviewed?: boolean;
    billNumber?: string;
    policyTypesJson?: string;
  },
  filters: {
    jurisdiction: string;
    type: string;
    search: string;
  },
) {
  const value = classificationOf(policy);
  return (
    (filters.jurisdiction === "All" ||
      value.jurisdiction === filters.jurisdiction) &&
    (filters.type === "All Types" ||
      value.policyTypes.includes(filters.type as PolicyType)) &&
    `${policy.title} ${policy.billNumber || ""} ${policy.source || policy.sourceUrl || ""}`
      .toLowerCase()
      .includes(filters.search.trim().toLowerCase())
  );
}
