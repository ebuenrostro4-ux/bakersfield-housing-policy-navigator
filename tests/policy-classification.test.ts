import test from "node:test";
import assert from "node:assert/strict";
import {
  classificationOf,
  matchesPolicyFilters,
  POLICY_TYPES,
  suggestClassification,
} from "../src/lib/policy-classification";
import { classificationData } from "../src/lib/api";
test("issuing jurisdiction distinguishes a California bill hosted by the City from City and County issuers", () => {
  assert.equal(
    suggestClassification({
      title: "AB 2011 Affordable Housing",
      source: "https://docs.bakersfieldcity.us/state-bill.pdf",
    }).jurisdiction,
    "State",
  );
  assert.equal(
    suggestClassification({
      title: "City of Bakersfield zoning ordinance",
      source: "https://docs.bakersfieldcity.us/ordinance.pdf",
    }).jurisdiction,
    "Local",
  );
  assert.equal(
    suggestClassification({
      title: "City of Bakersfield zoning ordinance",
      source: "https://docs.bakersfieldcity.us/ordinance.pdf",
      text: "City of Bakersfield\nAB 2011 is cited for background only.",
    }).jurisdiction,
    "Local",
  );
  assert.equal(
    suggestClassification({
      title: "Kern County housing plan",
      source: "https://www.kerncounty.com/plan",
    }).jurisdiction,
    "County",
  );
  assert.equal(
    suggestClassification({
      title: "Housing in Bakersfield",
      source: "https://bakersfieldcity.us.attacker.test/file",
    }).jurisdiction,
    "Unclassified",
  );
  assert.equal(
    suggestClassification({
      title: "General update",
      source: "https://unknown.test/",
    }).jurisdiction,
    "Unclassified",
  );
  assert.equal(
    suggestClassification({
      title: "City of Bakersfield",
      source: "https://bakersfieldcity.us/",
      demo: true,
    }).jurisdiction,
    "Unclassified",
  );
});
test("all jurisdiction tabs combine with every type and case-insensitive policy search", () => {
  const policies = ["Local", "County", "State"].flatMap((jurisdiction) =>
    POLICY_TYPES.map((type) => ({
      title: `${jurisdiction} ${type} policy`,
      jurisdiction,
      policyTypes: [type],
      billNumber: "X42",
      source: "https://example.test",
    })),
  );
  for (const jurisdiction of ["All", "Local", "County", "State"])
    for (const type of ["All Types", ...POLICY_TYPES]) {
      const matches = policies.filter((p) =>
        matchesPolicyFilters(p, { jurisdiction, type, search: "x42" }),
      );
      assert.equal(
        matches.length,
        (jurisdiction === "All" ? 3 : 1) *
          (type === "All Types" ? POLICY_TYPES.length : 1),
        `${jurisdiction}/${type}`,
      );
      assert.equal(
        policies.filter((p) =>
          matchesPolicyFilters(p, { jurisdiction, type, search: "no-match" }),
        ).length,
        0,
      );
    }
});
test("multiple suggestions stay unreviewed and manual corrections survive serialization", () => {
  const suggestion = suggestClassification({
    title: "AB 42 Zoning and Affordable Housing Development",
  });
  assert.deepEqual(suggestion.policyTypes, [
    "Zoning",
    "Housing Development",
    "Affordable Housing",
  ]);
  assert.equal(suggestion.classificationReviewed, false);
  const manual = {
    title: "AB 42",
    jurisdiction: "County",
    policyTypes: ["Funding", "Other"],
    classificationReviewed: true,
  };
  assert.deepEqual(classificationOf(JSON.parse(JSON.stringify(manual))), {
    jurisdiction: "County",
    policyTypes: ["Funding", "Other"],
    classificationReviewed: true,
  });
  assert.deepEqual(classificationOf({ title: "Unclear" }).policyTypes, []);
  const data = classificationData(manual, {
    title: "AB 42",
    sourceText: "",
    sourceUrl: "",
  });
  assert.equal(data.policyTypesJson, '["Funding","Other"]');
  assert.throws(() =>
    classificationData(
      { policyTypes: ["Invented"] },
      { title: "", sourceText: "", sourceUrl: "" },
    ),
  );
  assert.throws(() =>
    classificationData(
      { jurisdiction: "Federal" },
      { title: "", sourceText: "", sourceUrl: "" },
    ),
  );
});

test("requested categories have source suggestions and keep general funding separate", () => {
  assert.deepEqual(POLICY_TYPES.slice(0, 6), [
    "Planning",
    "Zoning",
    "Permitting",
    "Building Code",
    "Financial Subsidies",
    "Fair Housing",
  ]);
  for (const [title, expected] of [
    ["Housing Element and General Plan", "Planning"],
    ["Residential Building Code", "Building Code"],
    ["Rental Assistance and Housing Vouchers", "Financial Subsidies"],
    ["Affordable Housing Tax Credits", "Financial Subsidies"],
    ["Fair Housing and Reasonable Accommodations", "Fair Housing"],
  ]) {
    const suggestion = suggestClassification({ title });
    assert.ok(
      suggestion.policyTypes.includes(
        expected as (typeof POLICY_TYPES)[number],
      ),
      title,
    );
    assert.equal(suggestion.classificationReviewed, false);
  }
  assert.deepEqual(
    suggestClassification({ title: "Program Funding Appropriation" })
      .policyTypes,
    ["Funding"],
  );
});

test("legacy planning and building labels remain searchable without losing saved metadata", () => {
  const saved = {
    title: "Existing policy",
    jurisdiction: "State",
    policyTypesJson: '["Housing Planning","Building Standards","Funding"]',
    classificationReviewed: true,
  };
  const before = JSON.stringify(saved);
  assert.deepEqual(classificationOf(saved).policyTypes, [
    "Planning",
    "Building Code",
    "Funding",
  ]);
  for (const type of ["Planning", "Building Code"])
    assert.equal(
      matchesPolicyFilters(saved, {
        jurisdiction: "State",
        type,
        search: "existing",
      }),
      true,
    );
  assert.equal(JSON.stringify(saved), before);
  assert.equal(
    classificationData(
      { policyTypes: ["Housing Planning", "Planning", "Building Standards"] },
      { title: "Existing", sourceText: "", sourceUrl: "" },
    ).policyTypesJson,
    '["Planning","Building Code"]',
  );
});
