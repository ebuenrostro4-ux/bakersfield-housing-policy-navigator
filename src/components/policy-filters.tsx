"use client";
import { useState } from "react";
import {
  classificationOf,
  suggestClassification,
  POLICY_TYPES,
  JURISDICTIONS,
  type Classification,
} from "@/lib/policy-classification";
import { Field } from "./ui";
export function PolicyFilters({
  jurisdiction,
  type,
  search,
  onJurisdiction,
  onType,
  onSearch,
}: {
  jurisdiction: string;
  type: string;
  search: string;
  onJurisdiction: (value: string) => void;
  onType: (value: string) => void;
  onSearch: (value: string) => void;
}) {
  return (
    <div className="policy-filter-controls">
      <div
        className="jurisdiction-tabs"
        role="group"
        aria-label="Policy jurisdiction"
      >
        {["All", "Local", "County", "State"].map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={jurisdiction === value}
            onClick={() => onJurisdiction(value)}
          >
            {value}
          </button>
        ))}
      </div>
      <div className="policy-search-row">
        <Field label="Search Policies">
          <input
            type="search"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Policy name, number or source"
          />
        </Field>
        <Field label="Policy Type">
          <select value={type} onChange={(event) => onType(event.target.value)}>
            <option>All Types</option>
            {POLICY_TYPES.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
      </div>
    </div>
  );
}
export function ClassificationFields({
  value,
  onChange,
  onSuggest,
}: {
  value: Classification;
  onChange: (value: Classification) => void;
  onSuggest: () => void;
}) {
  return (
    <fieldset className="classification-fields">
      <legend>Classification</legend>
      <Field label="Jurisdiction">
        <select
          value={value.jurisdiction}
          onChange={(event) =>
            onChange({
              ...value,
              jurisdiction: event.target
                .value as Classification["jurisdiction"],
              classificationReviewed: true,
            })
          }
        >
          {JURISDICTIONS.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </Field>
      <div>
        <strong>Policy Types</strong>
        <div className="policy-type-options">
          {POLICY_TYPES.map((type) => (
            <label key={type}>
              <input
                type="checkbox"
                checked={value.policyTypes.includes(type)}
                onChange={(event) =>
                  onChange({
                    ...value,
                    policyTypes: event.target.checked
                      ? [...value.policyTypes, type]
                      : value.policyTypes.filter((item) => item !== type),
                    classificationReviewed: true,
                  })
                }
              />
              {type}
            </label>
          ))}
        </div>
      </div>
      <div className="workspace-actions">
        <button type="button" className="text-link" onClick={onSuggest}>
          Suggest from source
        </button>
        <small>
          {value.classificationReviewed
            ? "Edited by user"
            : "Suggestions need review"}
        </small>
      </div>
    </fieldset>
  );
}
export function ClassificationEditor({
  policy,
  save,
}: {
  policy: Parameters<
    typeof import("@/lib/policy-classification").classificationOf
  >[0];
  save: (value: Classification) => Promise<void>;
}) {
  const [value, setValue] = useState(() => classificationOf(policy)),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <details className="simple-disclosure">
      <summary>Jurisdiction and policy types</summary>
      <ClassificationFields
        value={value}
        onChange={setValue}
        onSuggest={() => setValue(suggestClassification(policy))}
      />
      <button
        type="button"
        className="btn secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            await save({ ...value, classificationReviewed: true });
            setMessage("Classification saved.");
          } catch {
            setMessage("Classification could not be saved. Try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Save Classification
      </button>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
