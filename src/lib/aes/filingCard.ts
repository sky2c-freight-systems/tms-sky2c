import { FILING_TABS, filingFields, type FilingFieldDef, type FilingTabKey } from "@/lib/aes/filingCatalog";
import type { FilingRequirement } from "@/lib/aes/filingRequirement";
import { equipmentCount, type EffectiveHandoff, type FilingView } from "@/lib/aes/aesFiling";

export interface CardField extends FilingFieldDef {
  value: string;
  tmsValue: string;
  source: string;
  note: string | null;
  edited: boolean;
  tmsChanged: boolean;
  savedTmsValue: string;
}

export interface CardSection {
  title: string;
  line: number | null;
  fields: CardField[];
}

export interface CardTab {
  key: FilingTabKey;
  label: string;
  sections: CardSection[];
  toFill: number;
  changed: number;
}

export interface FilingCardModel {
  tabs: CardTab[];
  lineCount: number;
  equipmentCount: number;
  requirement: FilingRequirement;
  filing: FilingView | null;
  fieldsHash: string;
  updatedAt: string | null;
  dropped: string[];
}

export function buildFilingCard(eff: EffectiveHandoff): FilingCardModel {
  const tmsRows = new Map(eff.tms.mapping.rows.map((r) => [r.code, r]));
  const edited = new Map(eff.edited.map((e) => [e.code, e]));
  const eqCount = equipmentCount(eff.tms.mapping);
  const defs = filingFields(eff.mapping.lineCount, eqCount);

  const tabs: CardTab[] = FILING_TABS.map((t) => ({ key: t.key, label: t.label, sections: [], toFill: 0, changed: 0 }));
  const byKey = new Map(tabs.map((t) => [t.key, t]));
  for (const def of defs) {
    const tab = byKey.get(def.tab);
    if (!tab) continue;
    const row = tmsRows.get(def.code);
    const edit = edited.get(def.code);
    const tmsValue = eff.tms.mapping.fields[def.code] ?? "";
    const value = eff.mapping.fields[def.code] ?? "";
    const field: CardField = {
      ...def,
      value,
      tmsValue,
      source: edit ? "Changed on this page" : row ? row.source : "Not in TMS",
      note: edit ? null : row?.note ? row.note.replace(/^Fill in AESDirect\b/, "Fill in here or in AESDirect") : null,
      edited: !!edit,
      tmsChanged: edit?.tmsChanged ?? false,
      savedTmsValue: edit?.tmsValue ?? tmsValue,
    };
    let section = tab.sections.find((s) => s.title === def.section);
    if (!section) {
      section = { title: def.section, line: def.line ?? null, fields: [] };
      tab.sections.push(section);
    }
    section.fields.push(field);
    if (def.editable && def.required && !value) tab.toFill += 1;
    if (edit) tab.changed += 1;
  }

  return {
    tabs,
    lineCount: eff.mapping.lineCount,
    equipmentCount: eqCount,
    requirement: eff.requirement,
    filing: eff.filing,
    fieldsHash: eff.fieldsHash,
    updatedAt: eff.filing?.updatedAt ?? null,
    dropped: eff.dropped,
  };
}
